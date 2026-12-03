import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = 'usage: node tools/cutover/due-count.ts --file <export.json> --at <RFC 3339 time>';
const RFC_3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

interface Export {
  lessons: { id: string; items?: { id: string }[] }[];
  words: { id: string; en?: string }[];
  srs: Record<string, { box: number; seen?: number; due: number } | null>;
}

interface Deps {
  read(path: string): string;
  log(line: string): void;
}

export function dueCount(data: Export, at: number): { legacyDue: number; dueOwnWords: number; newAhead: number; expected: number } {
  let legacyDue = 0;
  let dueOwnWords = 0;
  let newAhead = 0;
  const count = (key: string, own: boolean) => {
    const record = data.srs[key];
    const due = record ? record.due : Number.NEGATIVE_INFINITY;
    if (due <= at) {
      legacyDue += 1;
      if (own) dueOwnWords += 1;
    } else if (!own && record?.box === 0 && (record.seen ?? 0) === 0 && due > at) {
      newAhead += 1;
    }
  };
  for (const lesson of data.lessons) {
    for (const item of lesson.items ?? []) count(`${lesson.id}:${item.id}`, false);
  }
  for (const word of data.words) {
    if (word.en) count(`own:${word.id}`, true);
  }
  return { legacyDue, dueOwnWords, newAhead, expected: legacyDue - dueOwnWords + newAhead };
}

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: { file: { type: 'string' }, at: { type: 'string' } },
    });
  } catch {
    return undefined;
  }
}

function isExport(value: unknown): value is Export {
  if (typeof value !== 'object' || value === null) return false;
  const { lessons, words, srs } = value as Record<string, unknown>;
  return (
    Array.isArray(lessons) &&
    lessons.every((lesson) => isObject(lesson) && (lesson.items === undefined || (Array.isArray(lesson.items) && lesson.items.every(isObject)))) &&
    Array.isArray(words) &&
    words.every(isObject) &&
    typeof srs === 'object' &&
    srs !== null &&
    !Array.isArray(srs)
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseAt(at: string | undefined): number {
  if (typeof at !== 'string' || !RFC_3339.test(at)) return Number.NaN;
  const local = `${at.slice(0, 19)}Z`;
  if (Number.isNaN(Date.parse(local)) || new Date(local).toISOString().slice(0, 19) !== at.slice(0, 19)) return Number.NaN;
  return Date.parse(at);
}

export function main(argv: string[], deps: Deps): number {
  const parsed = parse(argv);
  const { file, at } = parsed?.values ?? {};
  const time = parseAt(at);
  if (parsed === undefined || typeof file !== 'string' || file === '' || parsed.positionals.length > 0 || Number.isNaN(time)) {
    deps.log(USAGE);
    return 2;
  }
  let text: string;
  try {
    text = deps.read(file);
  } catch {
    deps.log('cannot read the export file');
    return 1;
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    deps.log('the export file is not valid JSON');
    return 1;
  }
  if (!isExport(data)) {
    deps.log('not a legacy export');
    return 1;
  }
  const result = dueCount(data, time);
  deps.log(`legacy due: ${result.legacyDue}`);
  deps.log(`due own words: ${result.dueOwnWords}`);
  deps.log(`new ahead: ${result.newAhead}`);
  deps.log(`expected: ${result.expected}`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2), { read: (path) => readFileSync(path, 'utf8'), log: console.log });
}
