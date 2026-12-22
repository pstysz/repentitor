const TIMEOUT_MS = 10_000;

export const createLiveCommitAt =
  ({ fetch: fetchImpl, project }: { fetch: typeof fetch; project: string }): (() => Promise<number>) =>
  async () => {
    const response = await fetchImpl(`https://${project}.web.app/version.json`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`version.json failed with HTTP ${response.status}`);
    const commitAt = ((await response.json()) as { commitAt?: unknown } | null)?.commitAt;
    if (typeof commitAt !== 'number' || !Number.isInteger(commitAt) || commitAt <= 0) throw new Error('version.json holds no commitAt');
    return commitAt;
  };
