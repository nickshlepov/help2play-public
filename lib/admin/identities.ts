import "server-only";

/**
 * Bootstrap identities permitted to complete administrator MFA.
 * This list does NOT grant administrative privileges. Privileged operations
 * still require an explicit help2play_admin_users assignment and AAL2.
 *
 * The user IDs come from the server-only ADMIN_BOOTSTRAP_USER_IDS environment
 * variable (comma-separated UUIDs), so no account identifiers live in the code.
 */
function getBootstrapAdminUserIds(): string[] {
  return (process.env.ADMIN_BOOTSTRAP_USER_IDS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export function getBootstrapAdminIdentity(userId: string) {
  const normalizedUserId = userId.trim().toLowerCase();
  return getBootstrapAdminUserIds().includes(normalizedUserId)
    ? { userId: normalizedUserId }
    : null;
}
