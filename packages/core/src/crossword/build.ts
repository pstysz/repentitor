export type CrosswordWord = { readonly id: string; readonly answer: string; readonly clue: string };

type Direction = 'across' | 'down';

type CrosswordEntry = {
  readonly id: string;
  readonly number: number;
  readonly row: number;
  readonly col: number;
  readonly direction: Direction;
  readonly answer: string;
  readonly enumeration: readonly number[];
  readonly clue: string;
};

type SkipReason = 'chars' | 'length' | 'duplicate' | 'noFit';

export type Crossword = {
  readonly width: number;
  readonly height: number;
  readonly cells: readonly (readonly (string | null)[])[];
  readonly entries: readonly CrosswordEntry[];
  readonly skipped: readonly { readonly id: string; readonly reason: SkipReason }[];
};

type Kept = { readonly word: CrosswordWord; readonly answer: string; readonly enumeration: number[] };
type Start = { readonly row: number; readonly col: number; readonly direction: Direction };
type Placed = Start & { readonly kept: Kept };
type GridCell = { readonly letter: string; readonly directions: readonly Direction[] };
type Grid = Map<string, GridCell>;
type Bounds = { minRow: number; maxRow: number; minCol: number; maxCol: number };
type Choice = { readonly start: Start; readonly crossings: number; readonly area: number };

const MAX_SIZE = 15;
const MIN_LETTERS = 2;
const STEP: Record<Direction, { dr: number; dc: number }> = {
  across: { dr: 0, dc: 1 },
  down: { dr: 1, dc: 0 },
};

const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const key = (row: number, col: number): string => `${row},${col}`;
const perpendicular = (direction: Direction): Direction => (direction === 'across' ? 'down' : 'across');
const dropped = /[\s'’-]/g;

const strip = (answer: string): string => answer.replace(dropped, '');
const normalise = (answer: string): string => strip(answer).toUpperCase();

const enumerationOf = (answer: string): number[] =>
  answer
    .trim()
    .split(/[\s-]+/)
    .map((part) => normalise(part).length)
    .filter((count) => count > 0);

const skipReason = (stripped: string, seen: ReadonlySet<string>): SkipReason | null => {
  if (!/^[A-Za-z]*$/.test(stripped)) return 'chars';
  if (stripped.length < MIN_LETTERS || stripped.length > MAX_SIZE) return 'length';
  return seen.has(stripped.toUpperCase()) ? 'duplicate' : null;
};

const keepWords = (words: readonly CrosswordWord[]) => {
  const kept: Kept[] = [];
  const skipped: { id: string; reason: SkipReason }[] = [];
  const seen = new Set<string>();
  for (const word of words) {
    const answer = normalise(word.answer);
    const reason = skipReason(strip(word.answer), seen);
    if (reason === null) {
      seen.add(answer);
      kept.push({ word, answer, enumeration: enumerationOf(word.answer) });
    } else skipped.push({ id: word.id, reason });
  }
  return { kept, skipped };
};

const orderWords = (kept: readonly Kept[], seed: number): Kept[] => {
  const random = mulberry32(seed);
  return kept
    .map((item) => ({ item, key: random() }))
    .sort((a, b) => b.item.answer.length - a.item.answer.length || a.key - b.key)
    .map(({ item }) => item);
};

const cellsOf = (answer: string, start: Start): { row: number; col: number; letter: string }[] => {
  const { dr, dc } = STEP[start.direction];
  return [...answer].map((letter, i) => ({ row: start.row + dr * i, col: start.col + dc * i, letter }));
};

const hasSideNeighbour = (grid: Grid, row: number, col: number, direction: Direction): boolean => {
  const { dr, dc } = STEP[perpendicular(direction)];
  return grid.has(key(row - dr, col - dc)) || grid.has(key(row + dr, col + dc));
};

const crossingsOf = (grid: Grid, answer: string, start: Start): number | null => {
  const { dr, dc } = STEP[start.direction];
  if (grid.has(key(start.row - dr, start.col - dc))) return null;
  if (grid.has(key(start.row + dr * answer.length, start.col + dc * answer.length))) return null;
  let crossings = 0;
  for (const { row, col, letter } of cellsOf(answer, start)) {
    const cell = grid.get(key(row, col));
    if (cell === undefined) {
      if (hasSideNeighbour(grid, row, col, start.direction)) return null;
    } else if (cell.letter === letter && !cell.directions.includes(start.direction)) crossings += 1;
    else return null;
  }
  return crossings;
};

const extendBounds = (bounds: Bounds, answer: string, start: Start): Bounds => {
  const { dr, dc } = STEP[start.direction];
  const endRow = start.row + dr * (answer.length - 1);
  const endCol = start.col + dc * (answer.length - 1);
  return {
    minRow: Math.min(bounds.minRow, start.row),
    maxRow: Math.max(bounds.maxRow, endRow),
    minCol: Math.min(bounds.minCol, start.col),
    maxCol: Math.max(bounds.maxCol, endCol),
  };
};

const widthOf = (bounds: Bounds): number => bounds.maxCol - bounds.minCol + 1;
const heightOf = (bounds: Bounds): number => bounds.maxRow - bounds.minRow + 1;

const candidatesFor = (placed: readonly Placed[], answer: string): Start[] =>
  placed.flatMap((p) =>
    [...p.kept.answer].flatMap((letter, i) =>
      [...answer].flatMap((other, j) => {
        if (letter !== other) return [];
        const { dr, dc } = STEP[p.direction];
        const row = p.row + dr * i;
        const col = p.col + dc * i;
        const direction = perpendicular(p.direction);
        return [{ row: row - STEP[direction].dr * j, col: col - STEP[direction].dc * j, direction }];
      }),
    ),
  );

const isBetter = (next: Choice, best: Choice | null): boolean =>
  best === null || next.crossings > best.crossings || (next.crossings === best.crossings && next.area < best.area);

const chooseStart = (grid: Grid, placed: readonly Placed[], bounds: Bounds, answer: string): Start | null => {
  let best: Choice | null = null;
  for (const start of candidatesFor(placed, answer)) {
    const crossings = crossingsOf(grid, answer, start);
    if (crossings === null) continue;
    const grown = extendBounds(bounds, answer, start);
    if (widthOf(grown) > MAX_SIZE || heightOf(grown) > MAX_SIZE) continue;
    const next = { start, crossings, area: widthOf(grown) * heightOf(grown) };
    if (isBetter(next, best)) best = next;
  }
  return best?.start ?? null;
};

const addToGrid = (grid: Grid, answer: string, start: Start): void => {
  for (const { row, col, letter } of cellsOf(answer, start)) {
    const cell = grid.get(key(row, col));
    grid.set(key(row, col), { letter, directions: [...(cell?.directions ?? []), start.direction] });
  }
};

const placeAll = (ordered: readonly Kept[]) => {
  const first = ordered[0];
  const placed: Placed[] = [];
  const skipped: { id: string; reason: SkipReason }[] = [];
  if (first === undefined) return { placed, skipped };
  const grid: Grid = new Map();
  const origin: Start = { row: 0, col: 0, direction: 'across' };
  addToGrid(grid, first.answer, origin);
  placed.push({ ...origin, kept: first });
  let bounds = extendBounds({ minRow: 0, maxRow: 0, minCol: 0, maxCol: 0 }, first.answer, origin);
  for (const kept of ordered.slice(1)) {
    const start = chooseStart(grid, placed, bounds, kept.answer);
    if (start === null) {
      skipped.push({ id: kept.word.id, reason: 'noFit' });
      continue;
    }
    addToGrid(grid, kept.answer, start);
    placed.push({ ...start, kept });
    bounds = extendBounds(bounds, kept.answer, start);
  }
  return { placed, skipped };
};

const buildEntries = (placed: readonly Placed[]): { entries: CrosswordEntry[]; width: number; height: number } => {
  const minRow = Math.min(...placed.map((p) => p.row));
  const minCol = Math.min(...placed.map((p) => p.col));
  const shifted = placed.map((p) => ({ ...p, row: p.row - minRow, col: p.col - minCol }));
  const starts = [...new Set(shifted.map((p) => key(p.row, p.col)))]
    .map((k) => k.split(',').map(Number) as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([row, col]) => key(row, col));
  const entries = shifted
    .map((p) => ({
      id: p.kept.word.id,
      number: starts.indexOf(key(p.row, p.col)) + 1,
      row: p.row,
      col: p.col,
      direction: p.direction,
      answer: p.kept.answer,
      enumeration: p.kept.enumeration,
      clue: p.kept.word.clue,
    }))
    .sort((a, b) => a.number - b.number || (a.direction === 'across' ? -1 : 1));
  const bounds = shifted.reduce<Bounds>((acc, p) => extendBounds(acc, p.kept.answer, p), { minRow: 0, maxRow: 0, minCol: 0, maxCol: 0 });
  return { entries, width: widthOf(bounds), height: heightOf(bounds) };
};

export const buildCrossword = (words: readonly CrosswordWord[], seed: number): Crossword => {
  const { kept, skipped } = keepWords(words);
  const { placed, skipped: unplaced } = placeAll(orderWords(kept, seed));
  const allSkipped = [...skipped, ...unplaced];
  if (placed.length === 0) return { width: 0, height: 0, cells: [], entries: [], skipped: allSkipped };
  const { entries, width, height } = buildEntries(placed);
  const cells: (string | null)[][] = Array.from({ length: height }, () => Array<string | null>(width).fill(null));
  for (const entry of entries) {
    for (const { row, col, letter } of cellsOf(entry.answer, entry)) {
      const line = cells[row];
      if (line !== undefined) line[col] = letter;
    }
  }
  return { width, height, cells, entries, skipped: allSkipped };
};
