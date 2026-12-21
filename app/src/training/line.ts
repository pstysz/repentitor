const FULL_MAX = 25;
const COMPACT_MAX = 60;
const WINDOW = 17;
const HALF = 8;

export const compactLine = (total: number): boolean => total > FULL_MAX;

export const tinyLine = (total: number): boolean => total > COMPACT_MAX;

export const lineWindow = (total: number, at: number): { from: number; to: number; fadeStart: boolean; fadeEnd: boolean } => {
  if (!compactLine(total)) return { from: 0, to: total, fadeStart: false, fadeEnd: false };
  const from = Math.min(Math.max(at - HALF, 0), total - WINDOW);
  const to = from + WINDOW;
  return { from, to, fadeStart: from > 0, fadeEnd: to < total };
};
