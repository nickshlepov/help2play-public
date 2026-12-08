import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

const QUEUE_TABLE = "listing_photo_cleanup_queue";
const PHOTO_TABLE = "listing_photos";
const EXPECTED_BUCKET = "cleat-photos";
const BATCH_SIZE = 50;
const INITIAL_RETRY_DELAY_MS = 5 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 24 * 60 * 60 * 1000;
const REFERENCED_PHOTO_RECHECK_DELAY_MS = 24 * 60 * 60 * 1000;

type CleanupEntry = {
  id: number;
  bucket_id: string;
  object_path: string;
  attempt_count: number;
};

function describeError(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null) return JSON.stringify(error);
  return String(error);
}

function validateEntry(row: CleanupEntry) {
  if (row.bucket_id !== EXPECTED_BUCKET) {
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

function getRetryDelay(attemptCount: number) {
  return Math.min(
    INITIAL_RETRY_DELAY_MS * 2 ** attemptCount,
    MAX_RETRY_DELAY_MS
  );
}

async function updateQueueEntry(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  row: CleanupEntry,
  succeeded: boolean,
  errorMessage: string | null = null
) {
  const now = Date.now();
  const update = {
    attempt_count: row.attempt_count + 1,
    last_error: succeeded ? null : errorMessage,
    processed_at: succeeded ? new Date(now).toISOString() : null,
    next_attempt_at: succeeded
      ? new Date(now).toISOString()
      : new Date(now + getRetryDelay(row.attempt_count)).toISOString(),
  };

  const { data, error } = await admin
    .from(QUEUE_TABLE)
    .update(update)
    .eq("id", row.id)
    .is("processed_at", null)
    .select("id");

  if (error) {
    throw new Error(`Queue update failed for entry ${row.id}: ${describeError(error)}`);
  }

  return Array.isArray(data) && data.length > 0;
}

async function deferReferencedEntry(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  row: CleanupEntry
) {
  const nextAttemptAt = new Date(
    Date.now() + REFERENCED_PHOTO_RECHECK_DELAY_MS
  ).toISOString();

  const { error } = await admin
    .from(QUEUE_TABLE)
    .update({
      last_error: "Skipped: listing_photos still references this storage path; will recheck in 24 hours.",
      next_attempt_at: nextAttemptAt,
    })
    .eq("id", row.id)
    .is("processed_at", null);

  if (error) {
    throw new Error(
      `Could not defer referenced cleanup entry ${row.id}: ${describeError(error)}`
    );
  }
}

async function verifyObjectAbsent(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  bucket: string,
  objectPath: string
) {
  const separator = objectPath.lastIndexOf("/");
  const folder = separator === -1 ? "" : objectPath.substring(0, separator);
  const filename = objectPath.substring(separator + 1);

  const { data, error } = await admin.storage.from(bucket).list(folder, {
    search: filename,
    limit: 100,
  });

  if (error) {
    throw new Error(`Storage verification failed: ${describeError(error)}`);
  }

  if ((data || []).some((item) => item.name === filename)) {
    throw new Error(`Storage object still exists after removal: ${objectPath}`);
  }
}

async function processEntry(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  row: CleanupEntry
) {
  try {
    validateEntry(row);

    // Fail closed: never delete a Storage object while a live photo row references it.
    const { data: photo, error: photoLookupError } = await admin
      .from(PHOTO_TABLE)
      .select("id")
      .eq("storage_path", row.object_path)
      .limit(1)
      .maybeSingle();

    if (photoLookupError) {
      throw new Error(
        `Could not check live photo references: ${describeError(photoLookupError)}`
      );
    }

    if (photo) {
      await deferReferencedEntry(admin, row);
      console.warn(
        `Skipped listing photo cleanup entry ${row.id}: ${row.object_path} is still referenced by listing_photos.`
      );
      return { succeeded: true, skippedReferenced: true };
    }

    const { error } = await admin.storage
      .from(row.bucket_id)
      .remove([row.object_path]);

    if (error) throw error;

    await verifyObjectAbsent(admin, row.bucket_id, row.object_path);
    await updateQueueEntry(admin, row, true);
    return { succeeded: true, skippedReferenced: false };
  } catch (error) {
    const message = describeError(error);
    console.error(`Listing photo cleanup failed for queue entry ${row.id}: ${message}`);

    try {
      await updateQueueEntry(admin, row, false, message);
    } catch (updateError) {
      console.error(
        `Could not update failed cleanup entry ${row.id}: ${describeError(updateError)}`
      );
    }

    return { succeeded: false, skippedReferenced: false };
  }
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    console.error("CRON_SECRET is not configured.");
    return Response.json({ error: "Cron authentication is not configured." }, { status: 500 });
  }

  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const admin = createSupabaseAdminClient();
    const { data: rows, error } = await admin
      .from(QUEUE_TABLE)
      .select("id, bucket_id, object_path, attempt_count")
      .is("processed_at", null)
      .lte("next_attempt_at", new Date().toISOString())
      .order("next_attempt_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(BATCH_SIZE);

    if (error) throw new Error(`Queue read failed: ${describeError(error)}`);

    if (!rows?.length) {
      return Response.json({
        success: true,
        message: "No eligible photo cleanup entries.",
        processed: 0,
        skippedReferenced: 0,
        failed: 0,
      });
    }

    let processed = 0;
    let skippedReferenced = 0;
    let failed = 0;

    for (const row of rows as CleanupEntry[]) {
      const result = await processEntry(admin, row);
      if (!result.succeeded) failed++;
      else if (result.skippedReferenced) skippedReferenced++;
      else processed++;
    }

    console.log(
      `Listing photo cleanup finished: ${processed} processed, ${skippedReferenced} skipped because still referenced, ${failed} failed.`
    );

    if (failed > 0) {
      return Response.json(
        { success: false, processed, skippedReferenced, failed },
        { status: 500 }
      );
    }

    return Response.json({
      success: true,
      processed,
      skippedReferenced,
      failed,
      remainingBatchLimit: rows.length === BATCH_SIZE,
    });
  } catch (error) {
    console.error(`Listing photo cleanup cron failed: ${describeError(error)}`);
    return Response.json(
      { error: "Listing photo cleanup could not be completed." },
      { status: 500 }
    );
  }
}
