import { Timestamp } from 'firebase/firestore';

export type Mark = { seconds: number; nanoseconds: number; count: number };

export type Marks = { lessons?: Mark; progress?: Mark; words?: Mark; statsMonth?: string; statsCount?: number };

export type MarkStore = { read(uid: string): Marks; write(uid: string, marks: Marks): void };

type Instant = Pick<Mark, 'seconds' | 'nanoseconds'>;

const keyOf = (uid: string) => `repentitor.marks.${uid}`;

export function localMarkStore(storage: Storage): MarkStore {
  return {
    read(uid) {
      try {
        return JSON.parse(storage.getItem(keyOf(uid)) ?? '{}') as Marks;
      } catch {
        return {};
      }
    },
    write(uid, marks) {
      try {
        storage.setItem(keyOf(uid), JSON.stringify(marks));
      } catch {}
    },
  };
}

export function memoryMarkStore(): MarkStore {
  const values = new Map<string, Marks>();
  return {
    read: (uid) => values.get(uid) ?? {},
    write: (uid, marks) => {
      values.set(uid, marks);
    },
  };
}

const isLater = (a: Instant, b: Instant) => a.seconds > b.seconds || (a.seconds === b.seconds && a.nanoseconds > b.nanoseconds);

export function watermark(docs: { updatedAt: unknown; pending: boolean }[], previous: Instant | undefined): Instant | undefined {
  let best = previous;
  for (const doc of docs) {
    if (doc.pending || !(doc.updatedAt instanceof Timestamp)) continue;
    const { seconds, nanoseconds } = doc.updatedAt;
    if (!best || isLater({ seconds, nanoseconds }, best)) best = { seconds, nanoseconds };
  }
  return best;
}

export function monthsThrough(from: string, to: string): string[] {
  const months: string[] = [];
  let [year, month] = from.split('-').map(Number) as [number, number];
  const [lastYear, lastMonth] = to.split('-').map(Number) as [number, number];
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}
