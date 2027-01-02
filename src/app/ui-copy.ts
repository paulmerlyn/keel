export function withoutTrailingPeriod(value: string): string {
  if (/\b(?:U\.S|e\.g|i\.e)\.$/i.test(value)) return value;

  const normalized = value
    .replace(/\bU\.S\./g, "US")
    .replace(/\b(?:e\.g|i\.e)\./gi, "");
  const sentenceEndings = normalized.match(/[.!?](?=\s|$)/g) ?? [];

  return sentenceEndings.length > 1 ? value : value.replace(/\.$/, "");
}
