import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;

const QUEUE_TABLE = "listing_photo_cleanup_queue";
const DEFAULT_BUCKET = "cleat-photos";
const BATCH_SIZE = 50;

const INITIAL_RETRY_DELAY_MS = 5 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 24 * 60 * 60 * 1000;

const DRY_RUN = process.argv.includes("--dry-run");

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SECRET_KEY environment variable."
  );
  process.exit(1);
}

const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_SECRET_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }
);

function describeError(error) {
  if (error instanceof Error) return error.message;

  if (typeof error === "object" && error !== null) {
    return JSON.stringify(error);
  }

  return String(error);
}

function validateEntry(row) {
  if (row.bucket_id !== DEFAULT_BUCKET) {
    throw new Error(`Unexpected storage bucket: ${row.bucket_id}`);
  }

  if (
    !row.object_path ||
    row.object_path.startsWith("/") ||
    row.object_path.split("/").includes("..")
  ) {
    throw new Error("Invalid storage object path.");
  }
}

function getRetryDelay(attemptCount) {
  const delay =
    INITIAL_RETRY_DELAY_MS * Math.pow(2, attemptCount);

  return Math.min(delay, MAX_RETRY_DELAY_MS);
}

async function updateQueueEntry(row, succeeded, errorMessage = null) {
  const attemptCount = row.attempt_count + 1;

  const update = {
    attempt_count: attemptCount,
    last_error: succeeded ? null : errorMessage,
    processed_at: succeeded ? new Date().toISOString() : null,
    next_attempt_at: succeeded
      ? new Date().toISOString()
      : new Date(
          Date.now() + getRetryDelay(row.attempt_count)
        ).toISOString(),
  };

  const { data, error } = await supabase
    .from(QUEUE_TABLE)
    .update(update)
    .eq("id", row.id)
    .is("processed_at", null)
    .select("id");

  if (error) {
    throw new Error(
      `Queue update failed for entry ${row.id}: ${describeError(error)}`
    );
  }

  return Array.isArray(data) && data.length > 0;
}

async function verifyObjectAbsent(bucket, objectPath) {
  const separator = objectPath.lastIndexOf("/");
  const folder = separator === -1
    ? ""
    : objectPath.substring(0, separator);

  const filename = objectPath.substring(separator + 1);

  const { data, error } = await supabase.storage
    .from(bucket)
    .list(folder, {
      search: filename,
      limit: 100,
    });

  if (error) {
    throw new Error(
      `Storage verification failed: ${describeError(error)}`
    );
  }

  const stillExists = (data || []).some(
    (item) => item.name === filename
  );

  if (stillExists) {
    throw new Error(
      `Storage object still exists after removal: ${objectPath}`
    );
  }

  return true;
}

async function processEntry(row) {
  try {
    validateEntry(row);

    if (DRY_RUN) {
      console.log(
        `[DRY RUN] Would delete ${row.bucket_id}/${row.object_path}`
      );

      return { succeeded: true };
    }

    const { data, error: storageError } = await supabase.storage
      .from(row.bucket_id)
      .remove([row.object_path]);

    console.log(`Storage removal response for entry ${row.id}:`, {
      data,
      error: storageError,
    });

    if (storageError) {
      throw storageError;
    }

    await verifyObjectAbsent(row.bucket_id, row.object_path);

    const updated = await updateQueueEntry(row, true);

    if (updated) {
      console.log(`SUCCESS: Queue entry ${row.id}`);
    } else {
      console.log(`ALREADY PROCESSED: Queue entry ${row.id}`);
    }

    return { succeeded: true };
  } catch (error) {
    const message = describeError(error);

    console.error(`FAILED: Queue entry ${row.id}: ${message}`);

    if (DRY_RUN) {
      return { succeeded: false };
    }

    try {
      await updateQueueEntry(row, false, message);
    } catch (updateError) {
      console.error(describeError(updateError));
    }

    return { succeeded: false };
  }
}

async function main() {
  console.log("Starting listing photo cleanup worker.");

  const { data: rows, error } = await supabase
    .from(QUEUE_TABLE)
    .select("id, bucket_id, object_path, listing_id, attempt_count")
    .is("processed_at", null)
    .lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(BATCH_SIZE);

  if (error) {
    throw new Error(
      `Queue read failed: ${describeError(error)}`
    );
  }

  if (!rows || rows.length === 0) {
    console.log("No eligible photo cleanup entries.");
    return;
  }

  console.log(`Found ${rows.length} eligible entries.`);

  if (DRY_RUN) {
    console.log(
      "DRY RUN: No Storage or database changes will be made."
    );
  }

  let succeeded = 0;
  let failed = 0;

  for (const row of rows) {
    const result = await processEntry(row);

    if (result.succeeded) {
      succeeded++;
    } else {
      failed++;
    }
  }

  console.log("Cleanup worker finished.");

  if (DRY_RUN) {
    console.log(`Would process: ${succeeded}`);
  } else {
    console.log(`Successful: ${succeeded}`);
    console.log(`Failed: ${failed}`);
  }

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Cleanup worker encountered a fatal error:");
  console.error(describeError(error));
  process.exitCode = 1;
});

