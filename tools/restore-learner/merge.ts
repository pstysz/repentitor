import { isDeepStrictEqual } from 'node:util';
import { emptyCounters } from '@repentitor/core/stats/day';
import { type Collection, listOf, mapOf } from '../import-legacy/map.ts';
import { addBalance, type Counts, emptyBalance, groupOf, MAPS, type MergeBalance, mergeDoc } from '../import-legacy/merge.ts';

type Json = Record<string, unknown>;
type Update = [segments: string[], value: unknown][];

export type Tree = Readonly<Record<string, Json>>;

export type Write = { readonly path: string; readonly create: Json } | { readonly path: string; readonly update: Update };

export type RestoreBalance = MergeBalance & {
  readonly removed: Counts;
  readonly words: Counts;
  readonly sources: Counts & { notCreated: number; heldElsewhere: number };
};

type Context = { readonly serverTime: unknown; readonly liveSources: Tree; readonly balance: RestoreBalance };

type Name = Collection | 'removed' | 'words' | 'sources';

const NAMES: readonly string[] = ['lessons', 'progress', 'removed', 'words', 'stats', 'reviewLog', 'sources'];

const STAMPED: readonly Name[] = ['lessons', 'progress', 'removed', 'words'];

const counts = (): Counts => ({ added: 0, replaced: 0, keptDiffers: 0, same: 0, storedOnly: 0 });

export const emptyRestoreBalance = (): RestoreBalance => ({
  ...emptyBalance(),
  removed: counts(),
  words: counts(),
  sources: { ...counts(), notCreated: 0, heldElsewhere: 0 },
});

export const refusalOf = (from: string): string | null => (from === '(default)' ? "--from must name a restored database, not '(default)'" : null);

const nameOf = (path: string): Name | null => {
  const [root, , collection, id, ...rest] = path.split('/');
  if (root !== 'learners' || collection === undefined || id === undefined || rest.length > 0 || !NAMES.includes(collection)) return null;
  return collection === 'stats' && id === 'summary' ? null : (collection as Name);
};

const tally = (target: Counts, before: Json, imported: Json): void => {
  const merged = { ...imported, ...before };
  for (const key of new Set([...Object.keys(before), ...Object.keys(imported)])) target[groupOf(before, imported, merged, key)]++;
};

const missingKeys = (prefix: string[], before: Json, imported: Json): Update =>
  Object.keys(imported)
    .filter((key) => !Object.hasOwn(before, key))
    .map((key) => [[...prefix, key], imported[key]]);

const baseline = (name: Collection, before: Json, key: string): unknown =>
  name === 'stats' && Object.hasOwn(before, key) ? { ...emptyCounters(), ...mapOf(before[key]) } : before[key];

const lessonUpdate = (live: Json, merged: Json): Update => {
  const [before, after] = [mapOf(live.explanations), mapOf(merged.explanations)];
  return ['items', 'exercises'].flatMap((map) => missingKeys(['explanations', map], mapOf(before[map]), mapOf(after[map])));
};

const mergedUpdate = (name: Collection, path: string, live: Json | undefined, recovered: Json, balance: RestoreBalance): Update => {
  const doc = { collection: name, path, data: recovered };
  const merged = mergeDoc(doc, live).data;
  addBalance(balance, doc, live, { ...doc, data: merged });
  if (name === 'lessons') return lessonUpdate(live ?? {}, merged);
  const update: Update = [];
  for (const map of MAPS[name]) {
    const [before, after] = [mapOf(live?.[map]), mapOf(merged[map])];
    for (const key of Object.keys(mapOf(recovered[map]))) {
      if (!isDeepStrictEqual(after[key], baseline(name, before, key))) update.push([[map, key], after[key]]);
    }
  }
  const liveDays = new Set(listOf(live?.activeDays).map(String));
  const days = listOf(merged.activeDays);
  if (name === 'stats' && days.some((day) => !liveDays.has(String(day)))) update.push([['activeDays'], days]);
  return update;
};

const removedUpdate = (live: Json | undefined, recovered: Json, balance: RestoreBalance): Update =>
  ['items', 'exercises'].flatMap((map) => {
    const [before, imported] = [mapOf(live?.[map]), mapOf(recovered[map])];
    tally(balance.removed, before, imported);
    return missingKeys([map], before, imported);
  });

const wordsUpdate = (live: Json | undefined, recovered: Json, balance: RestoreBalance): Update => {
  const [before, imported] = [mapOf(live?.words), mapOf(recovered.words)];
  tally(balance.words, before, imported);
  const update: Update = [];
  for (const [[, id = ''], word] of missingKeys(['words'], before, imported)) {
    update.push([['words', id], word]);
    for (const map of ['items', 'explanations']) {
      if (Object.hasOwn(mapOf(recovered[map]), id) && !Object.hasOwn(mapOf(live?.[map]), id)) update.push([[map, id], mapOf(recovered[map])[id]]);
    }
  }
  return update;
};

const holds = (source: Json, id: string): boolean => {
  const sections = mapOf(source.sections);
  if (!Object.hasOwn(sections, id)) return false;
  const state = mapOf(sections[id]);
  return state.missing !== true && state.inOtherSource !== true;
};

const sourceWrite = (path: string, live: Json | undefined, recovered: Json, { liveSources, balance }: Context): Write | null => {
  if (live === undefined) {
    balance.sources.notCreated++;
    return null;
  }
  const [before, imported] = [mapOf(live.sections), mapOf(recovered.sections)];
  const merged = { ...imported, ...before };
  const update: Update = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(imported)])) {
    const free = Object.hasOwn(before, key) || !Object.entries(liveSources).some(([other, source]) => other !== path && holds(source, key));
    if (free) balance.sources[groupOf(before, imported, merged, key)]++;
    else balance.sources.heldElsewhere++;
    if (free && !Object.hasOwn(before, key)) update.push([['sections', key], imported[key]]);
  }
  return update.length === 0 ? null : { path, update };
};

export const planDoc = (path: string, live: Json | undefined, recovered: Json, context: Context): Write | null => {
  const name = nameOf(path);
  if (name === null) return null;
  if (name === 'sources') return sourceWrite(path, live, recovered, context);
  const { balance, serverTime } = context;
  const update =
    name === 'removed'
      ? removedUpdate(live, recovered, balance)
      : name === 'words'
        ? wordsUpdate(live, recovered, balance)
        : mergedUpdate(name, path, live, recovered, balance);
  const stamped = STAMPED.includes(name);
  if (live === undefined) return { path, create: stamped ? { ...recovered, updatedAt: serverTime } : recovered };
  if (update.length === 0) return null;
  return { path, update: stamped ? [...update, [['updatedAt'], serverTime]] : update };
};

export const planRestore = (input: {
  uid: string;
  serverTime: unknown;
  live: Tree;
  recovered: Tree;
}): { writes: Write[]; balance: RestoreBalance } => {
  const { uid, serverTime, live, recovered } = input;
  const prefix = `learners/${uid}/`;
  const own = (tree: Tree): [string, Json][] => Object.entries(tree).filter(([path]) => path.startsWith(prefix));
  const liveSources: Record<string, Json> = Object.fromEntries(own(live).filter(([path]) => nameOf(path) === 'sources'));
  const balance = emptyRestoreBalance();
  const writes = own(recovered).flatMap(([path, data]) => {
    const write = planDoc(path, live[path], data, { serverTime, liveSources, balance });
    if (write === null) return [];
    if (nameOf(path) === 'sources' && 'update' in write) {
      for (const [[, id = ''], value] of write.update) {
        liveSources[path] = { ...liveSources[path], sections: { ...mapOf(liveSources[path]?.sections), [id]: value } };
      }
    }
    return [write];
  });
  return { writes, balance };
};
