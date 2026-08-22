export function makeId(prefix: string, ...parts: Array<string | number>): string {
  const encoded = parts.map(part => encodeURIComponent(String(part))).join(":");
  return encoded.length > 0 ? `${prefix}:${encoded}` : prefix;
}
