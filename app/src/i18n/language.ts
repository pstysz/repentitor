export function pickLanguage(account: string | undefined, browser: readonly string[], available: readonly string[]): string {
  const find = (tag: string) => available.find((entry) => entry.toLowerCase() === tag.toLowerCase());
  for (const tag of [account, ...browser]) {
    if (tag === undefined) continue;
    const match = find(tag) ?? find(tag.split('-')[0] ?? tag);
    if (match !== undefined) return match;
  }
  return 'en';
}
