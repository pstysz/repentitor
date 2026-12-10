import { type ModelCallDeps, runModelCall, settingsFor } from '../model/call.ts';
import type { LogWrite } from '../model/log.ts';
import { suggestLevelDefinition } from '../model/suggest-level.ts';

export type LevelRun = (call: { uid: string; config: unknown; admin: boolean; timeoutMs: number; write?: LogWrite | undefined }) => Promise<void>;

export const createLevelRun =
  (deps: Omit<ModelCallDeps, 'timeoutMs' | 'write'>): LevelRun =>
  async ({ uid, config, admin, timeoutMs, write }) => {
    const { db, allowlist } = deps;
    const { output, format, promptVersion, taskClass } = suggestLevelDefinition;
    const result = await runModelCall(
      {
        settings: settingsFor(config, taskClass, allowlist),
        request: await suggestLevelDefinition.request({}, uid, db),
        output,
        format,
        promptVersion,
        uid,
        taskClass,
        admin,
        budget: 'interactive',
      },
      { ...deps, timeoutMs, ...(write === undefined ? {} : { write }) },
    );
    if (result.kind === 'ok') await suggestLevelDefinition.store?.({ db, uid, input: {}, answer: result.answer });
  };
