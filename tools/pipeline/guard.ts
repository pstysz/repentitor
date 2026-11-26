import type { CostGuard } from '@repentitor/pipeline/guard';
import { readLedger, reserve, settle, writeLedger } from '@repentitor/pipeline/ledger';

export const fileGuard = (path: string, ceiling: number, callTimeoutMs: number): CostGuard => ({
  callTimeoutMs,
  async reserve({ entries }) {
    const result = reserve(
      readLedger(path),
      entries.map(({ maxCost, ...entry }) => ({ ...entry, reserved: maxCost })),
      ceiling,
    );
    if (!result.ok) return result;
    writeLedger(path, result.ledger);
    return { ok: true };
  },
  async settle({ costs }) {
    writeLedger(
      path,
      costs.reduce((ledger, { id, actual }) => settle(ledger, id, actual), readLedger(path)),
    );
  },
});
