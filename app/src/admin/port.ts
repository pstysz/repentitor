import type { AuditEntry } from '@repentitor/core/store/audit-log';

declare const cursorBrand: unique symbol;

export type Cursor = { readonly [cursorBrand]: true };

export type AuditRow = Omit<AuditEntry, 'at'> & { id: string; at: number };

export type AuditPage = { entries: AuditRow[]; next: Cursor | null };

export type AdminPort = {
  auditLog: (after?: Cursor) => Promise<AuditPage>;
};
