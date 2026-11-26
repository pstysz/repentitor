export async function requestPersist(storage: Pick<StorageManager, 'persisted' | 'persist'> | undefined): Promise<void> {
  if (!storage?.persist) return;
  try {
    if (!(await storage.persisted())) await storage.persist();
  } catch {}
}
