export const withoutRemoved = <T extends string | { readonly key: string }>(values: readonly T[], removed: ReadonlySet<string>): T[] =>
  values.filter((value) => !removed.has(typeof value === 'string' ? value : value.key));
