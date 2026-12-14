import type { AuditEntry } from '@repentitor/core/store/audit-log';
import type { PlatformDay } from '@repentitor/core/store/platform-day';
import type { RegistrationRefusal } from '@repentitor/core/store/registration';

declare const cursorBrand: unique symbol;

export type Cursor = { readonly [cursorBrand]: true };

export type AuditRow = Omit<AuditEntry, 'at'> & { id: string; at: number };

export type AuditPage = { entries: AuditRow[]; next: Cursor | null };

export type RegistrationStatus = { state: 'open' | 'closed'; refusal: RegistrationRefusal | undefined };

export type DayRow = PlatformDay & { day: string };

export type AdminPort = {
  auditLog: (after?: Cursor) => Promise<AuditPage>;
  registration: () => Promise<RegistrationStatus>;
  setRegistration: (state: RegistrationStatus['state']) => Promise<void>;
  platformDays: (days: readonly string[]) => Promise<DayRow[]>;
};
