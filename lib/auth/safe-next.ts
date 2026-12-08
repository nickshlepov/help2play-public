/**
 * Only allow same-site relative destinations from authentication redirects.
 * Never use an unvalidated query parameter in a redirect.
 */
export function safeNextDestination(value: unknown): string {
  if (typeof value !== "string") return "/";

  const destination = value.trim();
  if (
    !destination.startsWith("/") ||
    destination.startsWith("//") ||
    destination.startsWith("/\\") ||
    destination.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(destination)
  ) {
    return "/";
  }

  // Check encoded separators too, including paths that would route back to
  // the challenge/callback and cause a sign-in loop.
  let decoded: string;
  try {
    decoded = decodeURIComponent(destination);
  } catch {
    return "/";
  }

  if (
    !decoded.startsWith("/") ||
    decoded.startsWith("//") ||
    decoded.startsWith("/\\") ||
    decoded.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(decoded) ||
    /^\/(?:admin\/mfa|auth\/callback)(?:\/|\?|#|$)/i.test(decoded)
  ) {
    return "/";
  }

  return destination;
}
