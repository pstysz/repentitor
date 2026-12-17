import { parameterCell } from '@repentitor/pipeline/models';

const RATE_WINDOW_MS = 3_600_000;

export const rateLimitOf = (markdown: string, name: string): number => {
  const match = /^(\d+) calls per account per hour in each instance$/.exec(parameterCell(markdown, name));
  if (match?.[1] === undefined) throw new Error(`docs/parameters.md "${name}" row does not parse`);
  return Number(match[1]);
};

export const createLimiter = (limit: number, now: () => number): ((uid: string) => boolean) => {
  const windows = new Map<string, { start: number; count: number }>();
  return (uid) => {
    const at = now();
    const current = windows.get(uid);
    if (!current || at - current.start >= RATE_WINDOW_MS) {
      windows.set(uid, { start: at, count: 1 });
      return true;
    }
    current.count += 1;
    return current.count <= limit;
  };
};
