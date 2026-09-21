// Converts a location-form description input (which is always a string in UI state,
// even when "empty") to the API/domain shape: a trimmed non-empty string, or null.
// Used by both the create flow (MainScreen) and the edit flow (EditLocationModal) so
// "no description" is represented identically everywhere instead of each screen
// inventing its own empty-string-vs-null convention.
export function normalizeDescriptionInput(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}
