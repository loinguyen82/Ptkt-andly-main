import { SIDEKICK_PROVIDER_KEY_MAX_LENGTH } from "./config";

export { SIDEKICK_PROVIDER_KEY_MAX_LENGTH } from "./config";

export function isValidProviderKey(value: string): boolean {
  const normalized = value.trim();
  return normalized.length <= SIDEKICK_PROVIDER_KEY_MAX_LENGTH
    && /^sk-[A-Za-z0-9._-]+$/u.test(normalized);
}

export function normalizeProviderKey(value: string): string {
  const normalized = value.trim();
  if (!isValidProviderKey(normalized)) {
    throw new Error("API key cần bắt đầu bằng sk-, không chứa khoảng trắng và dài tối đa 512 ký tự.");
  }
  return normalized;
}
