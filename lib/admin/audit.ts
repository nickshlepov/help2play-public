import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type Help2PlayAdminAuditEntry = {
  adminUserId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
};

/** Writes an append-only administrator audit record. */
export async function writeHelp2PlayAdminAuditLog(
  entry: Help2PlayAdminAuditEntry
): Promise<{ success: true } | { success: false }> {
  const action = entry.action.trim();
  const targetType = entry.targetType.trim();

  if (
    !action ||
    action.length > 100 ||
    !targetType ||
    targetType.length > 50
  ) {
    throw new Error("Invalid administrator audit entry.");
  }

  try {
    const adminClient = createSupabaseAdminClient();
    const { error } = await adminClient.from("help2play_admin_audit_log").insert({
      admin_user_id: entry.adminUserId,
      action,
      target_type: targetType,
      target_id: entry.targetId ?? null,
      details: entry.details ?? {},
    });

    if (error) {
      console.error("Administrator audit log write failed:", error);
      return { success: false };
    }

    return { success: true };
  } catch (error) {
    console.error("Administrator audit log write failed:", error);
    return { success: false };
  }
}
