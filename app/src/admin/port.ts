import type { AuditEntry } from '@repentitor/core/store/audit-log';
import type { RegistrationRefusal } from '@repentitor/core/store/registration';
import type { ServiceState } from '../service/ServiceState.tsx';

declare const cursorBrand: unique symbol;

export type Cursor = { readonly [cursorBrand]: true };

export type AuditRow = Omit<AuditEntry, 'at'> & { id: string; at: number };

export type AuditPage = { entries: AuditRow[]; next: Cursor | null };

export type RegistrationStatus = { state: 'open' | 'closed'; refusal: RegistrationRefusal | undefined };

export type ServiceStateStatus = { state: ServiceState; setBy: { actor: AuditEntry['actor']; at: number } | undefined };

export type AdminPort = {
  auditLog: (after?: Cursor) => Promise<AuditPage>;
  registration: () => Promise<RegistrationStatus>;
  setRegistration: (state: RegistrationStatus['state']) => Promise<void>;
  serviceState: () => Promise<ServiceStateStatus>;
  setServiceState: (state: ServiceState) => Promise<void>;
};
