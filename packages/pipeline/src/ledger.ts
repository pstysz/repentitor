import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

export type Entry = { id: string; model: string; batch: boolean; reserved: number; actual?: number };
export type Ledger = readonly Entry[];
export type Reservation = { ok: true; ledger: Ledger } | { ok: false; remaining: number };

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

export function spent(ledger: Ledger): number {
  return sum(ledger.map((entry) => entry.actual ?? entry.reserved));
}

export function reserve(ledger: Ledger, entries: readonly Omit<Entry, 'actual'>[], ceiling: number): Reservation {
  const ids = new Set(ledger.map((entry) => entry.id));
  for (const { id } of entries) {
    if (ids.has(id)) throw new Error(`the ledger already holds the id "${id}"`);
    ids.add(id);
  }
  const used = spent(ledger);
  if (used + sum(entries.map((entry) => entry.reserved)) > ceiling) return { ok: false, remaining: ceiling - used };
  return { ok: true, ledger: [...ledger, ...entries] };
}

export function settle(ledger: Ledger, id: string, actual: number): Ledger {
  const entry = ledger.find((candidate) => candidate.id === id);
  if (entry === undefined) throw new Error(`the ledger holds no id "${id}"`);
  if (entry.actual !== undefined) throw new Error(`the id "${id}" is already settled`);
  return ledger.map((candidate) => (candidate === entry ? { ...candidate, actual } : candidate));
}

export function readLedger(path: string): Ledger {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Ledger;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export function writeJson(path: string, value: unknown): void {
  const temp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

export function writeLedger(path: string, ledger: Ledger): void {
  writeJson(path, ledger);
}
