import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { dayKey } from '@repentitor/core/stats/flush';
import type { CostGuard } from '@repentitor/pipeline/guard';
import { readPipelineSettings } from '@repentitor/pipeline/models';
import { loadPrompt, toProfile } from '@repentitor/pipeline/request';
import { runSource, type SendPort, type SourceState, type StoredLesson } from '@repentitor/pipeline/run';
import { fileGuard } from './guard.ts';

export type Deps = { log: (line: string) => void; now?: () => Date; sendPath?: (guard: CostGuard) => SendPort };

type Profile = {
  settings: { timezone: string };
  learner: { displayName: string; nativeLanguage: string; level: string; interests: string[] };
};

const USAGE = 'usage: node tools/pipeline/cli.ts run --doc <documents.get JSON> --dir <state dir> --profile <profile JSON> --ceiling <USD>';

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

const writeJson = (path: string, value: unknown): void => {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

const noRequestPath: SendPort = async ({ requests }) => {
  throw new Error(`no request path is available. Sections to send: ${requests.map(({ sectionId }) => sectionId).join(', ')}`);
};

export async function main(argv: string[], deps: Deps): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        doc: { type: 'string' },
        dir: { type: 'string' },
        profile: { type: 'string' },
        ceiling: { type: 'string' },
      },
    });
    const { doc, dir, profile, ceiling } = values;
    if (
      positionals.length !== 1 ||
      positionals[0] !== 'run' ||
      doc === undefined ||
      dir === undefined ||
      profile === undefined ||
      ceiling === undefined
    ) {
      throw new Error(USAGE);
    }
    const limit = Number(ceiling);
    if (!Number.isFinite(limit) || limit <= 0) throw new Error('--ceiling must be a positive number');
    mkdirSync(dir, { recursive: true });
    const { settings, learner } = readJson<Profile>(profile);
    const now = (deps.now ?? (() => new Date()))();
    const sourcePath = join(dir, 'source.json');
    const lessonsDir = join(dir, 'lessons');
    const lessonPath = (sectionId: string): string => join(lessonsDir, `${sectionId}.json`);
    const pipelineSettings = readPipelineSettings();
    const result = await runSource({
      doc: readJson<GoogleDoc>(doc),
      state: existsSync(sourcePath) ? readJson<SourceState>(sourcePath) : { sections: {} },
      settings: pipelineSettings,
      prompt: loadPrompt(readFileSync(new URL('../../packages/pipeline/prompts/lesson.md', import.meta.url), 'utf8')),
      profile: toProfile(learner),
      date: dayKey(now.getTime(), settings.timezone),
      runId: now.toISOString().replace(/[-:.]/g, ''),
      learner: basename(dir),
      previous: (sectionId) => (existsSync(lessonPath(sectionId)) ? readJson<StoredLesson>(lessonPath(sectionId)) : undefined),
      send: deps.sendPath?.(fileGuard(join(dir, 'ledger.json'), limit, pipelineSettings.callTimeoutMs)) ?? noRequestPath,
    });
    if (!result.ok && result.report.sent.length === 0) {
      deps.log(`reservation refused, remaining budget: ${result.remaining.toFixed(4)} USD`);
      return 2;
    }
    mkdirSync(lessonsDir, { recursive: true });
    for (const { sectionId, stored } of result.lessons) writeJson(lessonPath(sectionId), stored);
    writeJson(sourcePath, result.state);
    writeJson(join(dir, 'report.json'), result.report);
    if (!result.ok) {
      deps.log(`reservation refused, remaining budget: ${result.remaining.toFixed(4)} USD`);
      return 2;
    }
    const { sent, written, unchanged, held, failures } = result.report;
    deps.log(`sent ${sent.length}, written ${written.length}, unchanged ${unchanged.length}, held ${held.length}, failures ${failures.length}`);
    return 0;
  } catch (error) {
    deps.log(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), { log: console.log });
}
