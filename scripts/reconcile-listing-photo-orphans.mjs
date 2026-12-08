import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;

const BUCKET = "cleat-photos";
const PHOTO_TABLE = "listing_photos";
const QUARANTINE_TABLE = "listing_photo_quarantine";
const SETTINGS_TABLE = "listing_photo_quarantine_settings";
const QUARANTINE_PREFIX = "__quarantine__/";
const PAGE_SIZE = 500;
const DB_PAGE_SIZE = 1000;
const MINIMUM_AGE_MS = 24 * 60 * 60 * 1000;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const INITIAL_RETRY_DELAY_MS = 5 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 24 * 60 * 60 * 1000;

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const RESTORE_RECENT = args.has("--restore-recent");
const RESTORE_ALL = args.has("--restore-all");

const allowedArgs = new Set(["--dry-run", "--restore-recent", "--restore-all"]);
for (const arg of args) {
  if (!allowedArgs.has(arg)) {
    console.error(`Unknown argument: ${arg}`);
    process.exit(1);
  }
}
if (RESTORE_RECENT && RESTORE_ALL) {
  console.error("Use either --restore-recent or --restore-all, not both.");
  process.exit(1);
}
if ((RESTORE_RECENT || RESTORE_ALL) && DRY_RUN) {
  console.error("Recovery commands cannot be combined with --dry-run.");
  process.exit(1);
}
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY environment variable.");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});

const stats = {
  scanned: 0,
  images: 0,
  candidates: 0,
  quarantined: 0,
  restored: 0,
  deleted: 0,
  skipped: 0,
  failed: 0,
  warnings: 0,
};

function describeError(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null) return JSON.stringify(error);
  return String(error);
}

function logWarning(message) {
  stats.warnings++;
  console.warn(`WARNING: ${message}`);
}

function logFailure(message) {
  stats.failed++;
  console.error(`ERROR: ${message}`);
}

function retryDelay(attemptCount) {
  return Math.min(
    INITIAL_RETRY_DELAY_MS * 2 ** Math.max(0, attemptCount),
    MAX_RETRY_DELAY_MS
  );
}

function validPath(path) {
  return typeof path === "string" &&
    path.length > 0 &&
    !path.startsWith("/") &&
    !path.split("/").includes("..") &&
    !path.includes("\\");
}

function objectPath(object) {
  // listV2 file entries expose the full object key as `key`; `name` is
  // retained as a compatibility fallback.
  return object.key || object.name || null;
}

function objectMimeType(object) {
  return (
    object.metadata?.mimetype ||
    object.metadata?.contentType ||
    object.metadata?.content_type ||
    object.contentType ||
    ""
  ).toLowerCase();
}

function objectCreatedAt(object) {
  return object.created_at || null;
}

function isImageObject(object) {
  const mimeType = objectMimeType(object);
  if (mimeType.startsWith("image/")) return true;
  // Some legacy objects may have incomplete metadata. Extension fallback is
  // deliberately limited to common image formats; age is still checked.
  return /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(objectPath(object) || "");
}

async function readSettings() {
  const { data, error } = await supabase
    .from(SETTINGS_TABLE)
    .select("automatic_quarantine_enabled, permanent_deletion_enabled")
    .eq("id", 1)
    .single();

  if (error || !data) {
    throw new Error(`Could not read quarantine safety settings: ${describeError(error)}`);
  }
  return data;
}

async function readAllPhotoReferences() {
  const references = new Set();
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from(PHOTO_TABLE)
      .select("storage_path")
      .order("storage_path", { ascending: true })
      .range(offset, offset + DB_PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Could not read listing photo references: ${describeError(error)}`);
    }

    for (const row of data || []) {
      if (typeof row.storage_path === "string") references.add(row.storage_path);
    }

    if (!data || data.length < DB_PAGE_SIZE) break;
    offset += DB_PAGE_SIZE;
  }
  return references;
}

async function scanBucketCompletely() {
  const objects = [];
  let cursor;
  const seenCursors = new Set();

  while (true) {
    const { data, error } = await supabase.storage.from(BUCKET).listV2({
      limit: PAGE_SIZE,
      with_delimiter: false,
      ...(cursor ? { cursor } : {}),
    });

    if (error || !data) {
      throw new Error(
        `Storage scan failed; no reconciliation changes will be made: ${describeError(error)}`
      );
    }

    objects.push(...(data.objects || []));

    if (!data.hasNext) break;

    if (!data.nextCursor || seenCursors.has(data.nextCursor)) {
      throw new Error(
        "Storage pagination returned an invalid or repeated cursor; scan aborted without changes."
      );
    }

    seenCursors.add(data.nextCursor);
    cursor = data.nextCursor;
  }

  return objects;
}

async function readActiveQuarantineRecords() {
  const records = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from(QUARANTINE_TABLE)
      .select("*")
      .not("status", "in", '("restored","deleted","cancelled")')
      .order("id", { ascending: true })
      .range(offset, offset + DB_PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Could not read quarantine records: ${describeError(error)}`);
    }
    records.push(...(data || []));
    if (!data || data.length < DB_PAGE_SIZE) break;
    offset += DB_PAGE_SIZE;
  }
  return records;
}

async function getObjectInfo(path) {
  const { data, error } = await supabase.storage.from(BUCKET).info(path);
  if (!error && data) return data;

  const status = Number(error?.statusCode || error?.status || 0);
  if (status === 404 || /not found|does not exist/i.test(describeError(error))) {
    return null;
  }
  throw new Error(`Could not inspect Storage object ${path}: ${describeError(error)}`);
}

async function updateRecord(id, values) {
  const { data, error } = await supabase
    .from(QUARANTINE_TABLE)
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`Could not update quarantine record ${id}: ${describeError(error)}`);
  }
}

async function recordFailure(row, error) {
  const message = describeError(error);
  if (DRY_RUN) {
    logFailure(`Dry-run check for record ${row.id}: ${message} (no retry state changed).`);
    return;
  }

  const attempts = (row.attempt_count || 0) + 1;
  try {
    await updateRecord(row.id, {
      attempt_count: attempts,
      last_error: message,
      next_attempt_at: new Date(Date.now() + retryDelay(attempts - 1)).toISOString(),
    });
  } catch (updateError) {
    logFailure(
      `Record ${row.id} failed (${message}); retry state could not be saved (${describeError(updateError)}).`
    );
    return;
  }
  logFailure(`Record ${row.id}: ${message}`);
}

async function hasPhotoReference(path) {
  const { data, error } = await supabase
    .from(PHOTO_TABLE)
    .select("storage_path")
    .eq("storage_path", path)
    .limit(1);

  if (error) {
    throw new Error(`Reference check failed for ${path}: ${describeError(error)}`);
  }
  return Array.isArray(data) && data.length > 0;
}

async function verifyExists(path) {
  const info = await getObjectInfo(path);
  if (!info) throw new Error(`Expected Storage object is missing: ${path}`);
  return info;
}

async function verifyAbsent(path) {
  const info = await getObjectInfo(path);
  if (info) throw new Error(`Storage object still exists: ${path}`);
}

async function quarantineRecord(row, allowNewMove = true) {
  const original = await getObjectInfo(row.original_path);
  const quarantined = await getObjectInfo(row.quarantine_path);

  if (original && quarantined) {
    throw new Error(
      `Both original and quarantine paths exist. Neither was changed: ${row.original_path}`
    );
  }

  // Recover an interrupted move even if automatic quarantine has since been
  // switched OFF. Check for a new database reference before finalizing it.
  if (!original && quarantined) {
    if (await hasPhotoReference(row.original_path)) {
      await restoreRecord(
        row,
        "database reference found after interrupted quarantine"
      );
      return;
    }

    if (DRY_RUN) {
      console.log(
        `[DRY RUN] Would finalize already-moved object: ${row.original_path}`
      );
      return;
    }

    const quarantinedAt = row.quarantined_at || new Date().toISOString();

    await updateRecord(row.id, {
      status: "quarantined",
      quarantined_at: quarantinedAt,
      delete_after:
        row.delete_after || new Date(Date.now() + RETENTION_MS).toISOString(),
      last_error: null,
      next_attempt_at: new Date().toISOString(),
    });

    return;
  }

  if (!original && !quarantined) {
    throw new Error(
      `Neither original nor quarantine object exists for record ${row.id}.`
    );
  }

  if (!allowNewMove) {
    stats.skipped++;
    return;
  }

  if (DRY_RUN) {
    console.log(`[DRY RUN] Would quarantine ${row.original_path}`);
    return;
  }

  if (await hasPhotoReference(row.original_path)) {
    await updateRecord(row.id, {
      status: "cancelled",
      last_error: null,
    });

    stats.skipped++;
    console.log(
      `CANCELLED: A database reference now exists for ${row.original_path}`
    );
    return;
  }

  await updateRecord(row.id, {
    status: "quarantining",
    last_error: null,
  });

  const { error } = await supabase.storage
    .from(BUCKET)
    .move(row.original_path, row.quarantine_path);

  if (error) {
    throw new Error(
      `Storage move to quarantine failed: ${describeError(error)}`
    );
  }

  await verifyExists(row.quarantine_path);
  await verifyAbsent(row.original_path);

  const quarantinedAt = new Date().toISOString();

  await updateRecord(row.id, {
    status: "quarantined",
    quarantined_at: quarantinedAt,
    delete_after: new Date(Date.now() + RETENTION_MS).toISOString(),
    last_error: null,
    next_attempt_at: quarantinedAt,
  });

  stats.quarantined++;
  console.log(`QUARANTINED: ${row.original_path}`);
}

async function restoreRecord(row, reason) {
  const original = await getObjectInfo(row.original_path);
  const quarantined = await getObjectInfo(row.quarantine_path);

  if (original && quarantined) {
    throw new Error(
      `Restore conflict: original path is occupied. Quarantined copy retained: ${row.original_path}`
    );
  }

  if (original && !quarantined) {
    if (DRY_RUN) {
      console.log(`[DRY RUN] Original is already present; would close recovery record ${row.id}.`);
      return;
    }
    await updateRecord(row.id, { status: "restored", last_error: null });
    stats.restored++;
    console.log(`RESTORED (already completed): ${row.original_path}`);
    return;
  }

  if (!original && !quarantined) {
    throw new Error(`Neither original nor quarantine object exists for record ${row.id}.`);
  }

  if (DRY_RUN) {
    console.log(`[DRY RUN] Would restore ${row.quarantine_path} to ${row.original_path}`);
    return;
  }

  // Preflight check plus Storage's destination-conflict response protects an
  // existing replacement photo. We never remove or overwrite the destination.
  if (await getObjectInfo(row.original_path)) {
    throw new Error(
      `Restore stopped: original path became occupied. Quarantined copy retained: ${row.original_path}`
    );
  }

  await updateRecord(row.id, { status: "restoring", last_error: null });

  const { error } = await supabase.storage
    .from(BUCKET)
    .move(row.quarantine_path, row.original_path);

  if (error) throw new Error(`Storage restore failed: ${describeError(error)}`);

  await verifyExists(row.original_path);
  await verifyAbsent(row.quarantine_path);
  await updateRecord(row.id, { status: "restored", last_error: null });

  stats.restored++;
  console.log(`RESTORED (${reason}): ${row.original_path}`);
}

async function permanentlyDeleteRecord(row) {
  if (!row.delete_after || new Date(row.delete_after).getTime() > Date.now()) {
    stats.skipped++;
    return;
  }

  if (await hasPhotoReference(row.original_path)) {
    await restoreRecord(row, "database reference found");
    return;
  }

  const original = await getObjectInfo(row.original_path);
  const quarantined = await getObjectInfo(row.quarantine_path);

  if (original) {
    throw new Error(`Permanent deletion blocked because the original path is occupied: ${row.original_path}`);
  }
  if (!quarantined) {
    if (!DRY_RUN) await updateRecord(row.id, { status: "deleted", last_error: null });
    return;
  }

  if (DRY_RUN) {
    console.log(`[DRY RUN] Would permanently delete ${row.quarantine_path}`);
    return;
  }

  if (await hasPhotoReference(row.original_path)) {
    await restoreRecord(row, "database reference found at final check");
    return;
  }

  await updateRecord(row.id, { status: "deleting", last_error: null });
  const { error } = await supabase.storage.from(BUCKET).remove([row.quarantine_path]);
  if (error) throw new Error(`Permanent Storage deletion failed: ${describeError(error)}`);

  await verifyAbsent(row.quarantine_path);
  await updateRecord(row.id, { status: "deleted", last_error: null });

  stats.deleted++;
  console.log(`PERMANENTLY DELETED: ${row.original_path}`);
}

async function emergencyRestore(records, mode) {
  const cutoff = Date.now() - MINIMUM_AGE_MS;
  const selected = records.filter((row) => {
    if (["restored", "deleted", "cancelled"].includes(row.status)) return false;
    if (mode === "all") return true;
    const timestamp = row.quarantined_at || row.detected_at;
    return timestamp && new Date(timestamp).getTime() >= cutoff;
  });

  console.log(`Emergency recovery (${mode}): ${selected.length} record(s).`);
  for (const row of selected) {
    try {
      await restoreRecord(row, `emergency restore-${mode}`);
    } catch (error) {
      await recordFailure(row, error);
    }
  }
}

async function createQuarantineRecord(object) {
  const path = objectPath(object);
  const quarantinePath = `${QUARANTINE_PREFIX}${randomUUID()}/${path}`;

  const { data, error } = await supabase
    .from(QUARANTINE_TABLE)
    .insert({
      bucket_id: BUCKET,
      original_path: path,
      quarantine_path: quarantinePath,
      status: "detected",
      detected_at: new Date().toISOString(),
      next_attempt_at: new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      stats.skipped++;
      return null;
    }
    throw new Error(`Could not create quarantine record for ${path}: ${describeError(error)}`);
  }
  return data;
}

async function main() {
  console.log("Starting listing photo orphan reconciliation.");
  console.log(`Bucket: ${BUCKET}`);
  if (DRY_RUN) console.log("DRY RUN: no Storage or database changes will be made.");

  // Emergency recovery bypasses both automation switches.
  if (RESTORE_RECENT || RESTORE_ALL) {
    const records = await readActiveQuarantineRecords();
    await emergencyRestore(records, RESTORE_ALL ? "all" : "recent");
    printReport();
    return;
  }

  const settings = await readSettings();
  const records = await readActiveQuarantineRecords();
  let storageObjects = [];
  let references = new Set();

  // Finish both complete reads before any new quarantine action.
  if (settings.automatic_quarantine_enabled) {
    storageObjects = await scanBucketCompletely();
    stats.scanned = storageObjects.length;
    references = await readAllPhotoReferences();
  } else {
    console.log("Automatic quarantine is OFF: new orphan discovery is skipped.");
  }

  // Existing recovery remains active with automatic quarantine OFF. A
  // quarantining row is only finalized in OFF mode if its move already happened.
  for (const row of records) {
    if (row.next_attempt_at && new Date(row.next_attempt_at).getTime() > Date.now()) {
      stats.skipped++;
      continue;
    }

    try {
      if (row.status === "detected") {
        if (settings.automatic_quarantine_enabled) await quarantineRecord(row, true);
      } else if (row.status === "quarantining") {
        await quarantineRecord(row, settings.automatic_quarantine_enabled);
      } else if (row.status === "restoring") {
        await restoreRecord(row, "resume interrupted restoration");
      } else if (row.status === "quarantined") {
        if (await hasPhotoReference(row.original_path)) {
          await restoreRecord(row, "database reference found");
        } else if (settings.permanent_deletion_enabled) {
          await permanentlyDeleteRecord(row);
        }
      } else if (row.status === "deleting" && settings.permanent_deletion_enabled) {
        await permanentlyDeleteRecord(row);
      }
    } catch (error) {
      await recordFailure(row, error);
    }
  }

  if (settings.automatic_quarantine_enabled) {
    const activePaths = new Set(
      records
        .filter((row) => !["restored", "deleted", "cancelled"].includes(row.status))
        .map((row) => row.original_path)
    );
    const cutoff = Date.now() - MINIMUM_AGE_MS;

    stats.images = storageObjects.filter(isImageObject).length;
    const candidates = storageObjects.filter((object) => {
      const path = objectPath(object);
      if (!path || !validPath(path)) return false;
      if (path.startsWith(QUARANTINE_PREFIX)) return false;
      if (path.endsWith(".emptyFolderPlaceholder")) return false;
      if (!isImageObject(object)) return false;

      const createdAt = objectCreatedAt(object);
      if (!createdAt || Number.isNaN(new Date(createdAt).getTime())) {
        logWarning(`Skipping image with no reliable creation timestamp: ${path}`);
        return false;
      }
      if (new Date(createdAt).getTime() > cutoff) return false;
      if (references.has(path) || activePaths.has(path)) return false;
      return true;
    });

    stats.candidates = candidates.length;
    console.log(
      `Complete scan: ${stats.scanned} objects; ${stats.images} images; ${candidates.length} orphan candidate(s).`
    );

    for (const object of candidates) {
      const path = objectPath(object);
      try {
        // Fresh DB check immediately before registering/moving each candidate.
        if (await hasPhotoReference(path)) {
          stats.skipped++;
          continue;
        }
        if (DRY_RUN) {
          console.log(`[DRY RUN] Candidate: ${path}`);
          continue;
        }

        const row = await createQuarantineRecord(object);
        if (!row) continue;
        await quarantineRecord(row, true);
      } catch (error) {
        logFailure(`${path}: ${describeError(error)}`);
      }
    }
  }

  printReport();
}

function printReport() {
  console.log("\n========== RECONCILIATION REPORT ==========");
  console.log(`Scanned objects:          ${stats.scanned}`);
  console.log(`Image objects:            ${stats.images}`);
  console.log(`Orphan candidates:        ${stats.candidates}`);
  console.log(`Quarantined:              ${stats.quarantined}`);
  console.log(`Restored:                 ${stats.restored}`);
  console.log(`Permanently deleted:      ${stats.deleted}`);
  console.log(`Skipped:                  ${stats.skipped}`);
  console.log(`Warnings:                 ${stats.warnings}`);
  console.log(`Errors:                   ${stats.failed}`);
  console.log("===========================================\n");

  if (stats.failed > 0) {
    console.error("RED FLAG: One or more operations failed. Review the errors above.");
    process.exitCode = 1;
  } else if (stats.warnings > 0) {
    console.warn("WARNING: Review the warnings above.");
  } else {
    console.log("Reconciliation completed without reported errors.");
  }
}

main().catch((error) => {
  console.error("FATAL: Listing photo reconciliation aborted.");
  console.error(describeError(error));
  process.exitCode = 1;
});