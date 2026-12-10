import { createContext, type JSX, type ReactNode, useContext } from 'react';
import type { AdminPort } from './port.ts';

const AdminContext = createContext<AdminPort | undefined>(undefined);

export function AdminDataProvider({ port, children }: { port: AdminPort | undefined; children?: ReactNode }): JSX.Element {
  return <AdminContext value={port}>{children}</AdminContext>;
}

export function useAdminPort(): AdminPort | undefined {
  return useContext(AdminContext);
}
