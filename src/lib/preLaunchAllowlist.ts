export const PRE_LAUNCH_ALLOWED_EMAILS: readonly string[] = [
  "fepasantander@gmail.com",
];

export function isPreLaunchAllowedEmail(email?: string | null): boolean {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return false;
  return PRE_LAUNCH_ALLOWED_EMAILS.includes(normalized);
}
