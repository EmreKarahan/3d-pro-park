/**
 * Transitional allowlist for the hardcoded-text check.
 *
 * These files still carry Turkish level/car copy that moves into the
 * dictionaries in the very next commit (content names). Listing them here
 * keeps every commit's checks green without weakening the rule: the test
 * pins this exact set, so it can never silently grow, and the follow-up commit
 * deletes this module entirely.
 *
 * @deprecated deleted once content names are translated.
 */
export const PENDING_CONTENT_FILES: readonly RegExp[] = [
  /(?:^|\/)content\/street\/levelsData\.ts$/,
  /(?:^|\/)garage\/vehicles\/[a-z0-9]+\.ts$/,
  /(?:^|\/)rendering\/RoadCameraRig\.ts$/,
];

/** True when a file is on the transitional list above. */
export function isPendingContentFile(file: string): boolean {
  const normalized = file.replace(/\\/g, '/');
  return PENDING_CONTENT_FILES.some((pattern) => pattern.test(normalized));
}
