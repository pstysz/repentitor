import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const workflowsDir = resolve(root, '.github/workflows');

type Job = { name: string; body: string };

function jobsOf(text: string): { head: string; jobs: Job[] } {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  const end = start < 0 ? lines.length : start;
  const jobs: Job[] = [];
  for (const line of lines.slice(end + 1)) {
    const name = /^ {2}([\w-]+):\s*$/.exec(line)?.[1];
    const last = jobs.at(-1);
    if (name) {
      jobs.push({ name, body: '' });
    } else if (last) {
      last.body += `${line}\n`;
    }
  }
  return { head: `${lines.slice(0, end).join('\n')}\n`, jobs };
}

const identity = /id-token:\s*write|permissions:\s*write-all/;

function holdsIdentity(head: string, body: string): boolean {
  if (identity.test(body)) {
    return true;
  }
  return !/^ {4}permissions:/m.test(body) && identity.test(head);
}

function findings(body: string): string[] {
  const found: string[] = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    for (const match of line.matchAll(/\bnpm (\S+)/g)) {
      if (match[1] !== 'ci' || !line.includes('--ignore-scripts')) {
        found.push(`npm: ${line}`);
      }
    }
    if (/\bnpx\b(?! --no-install firebase )/.test(line)) {
      found.push(`npx: ${line}`);
    }
    if (/(?<![\w./-])(node|yarn|pnpm|bun) /.test(line)) {
      found.push(`runtime: ${line}`);
    }
    if (/\buses:\s*\.\//.test(line)) {
      found.push(`local action: ${line}`);
    }
  }
  return found;
}

function groupOf(block: string, indent: number): string {
  return new RegExp(`^ {${indent}}group:\\s*(.*?)\\s*$`, 'm').exec(block)?.[1] ?? '';
}

const workflows = readdirSync(workflowsDir)
  .filter((file) => /\.ya?ml$/.test(file))
  .sort()
  .map((file) => ({ file, ...jobsOf(readFileSync(resolve(workflowsDir, file), 'utf8')) }));

const identityJobs = workflows.flatMap(({ file, head, jobs }) =>
  jobs.filter((job) => holdsIdentity(head, job.body)).map((job) => ({ id: `${file} ${job.name}`, body: job.body })),
);

const dependabot = readFileSync(resolve(root, '.github/dependabot.yml'), 'utf8');
const ecosystems = dependabot
  .split(/^ {2}- package-ecosystem: /m)
  .slice(1)
  .map((entry) => ({ name: entry.slice(0, entry.indexOf('\n')).trim(), entry }));

describe('the job split of a workflow text', () => {
  const inherited = [
    'name: x',
    'permissions:',
    '  id-token: write',
    '',
    'jobs:',
    '  deploy:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: echo deploy',
    '  build:',
    '    runs-on: ubuntu-latest',
    '    permissions:',
    '      contents: read',
    '    steps:',
    '      - run: echo build',
    '',
  ].join('\n');

  it('names each job and keeps the lines before the jobs as the head', () => {
    const { head, jobs } = jobsOf(inherited);
    expect(head).toContain('id-token: write');
    expect(head).not.toContain('runs-on');
    expect(jobs.map((job) => job.name)).toEqual(['deploy', 'build']);
    expect(jobs[0]?.body).toContain('echo deploy');
    expect(jobs[0]?.body).not.toContain('echo build');
  });

  it('counts a job that takes id-token: write from the workflow', () => {
    const { head, jobs } = jobsOf(inherited);
    expect(holdsIdentity(head, jobs[0]?.body ?? '')).toBe(true);
  });

  it('does not count a job with its own permissions block and no id-token', () => {
    const { head, jobs } = jobsOf(inherited);
    expect(holdsIdentity(head, jobs[1]?.body ?? '')).toBe(false);
  });

  it('counts a job that sets id-token: write itself', () => {
    expect(holdsIdentity('permissions: {}\n', '    permissions:\n      id-token: write\n')).toBe(true);
  });

  it('counts a job with permissions: write-all', () => {
    expect(holdsIdentity('permissions: {}\n', '    permissions: write-all\n')).toBe(true);
  });
});

describe('the command rules of a job with the deploy identity', () => {
  it.each([
    '      - run: npm ci --ignore-scripts',
    '        run: npx --no-install firebase deploy --only hosting:review',
    '          cache: npm',
    '          node-version-file: .nvmrc',
    '      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0',
  ])('accepts "%s"', (line) => {
    expect(findings(line)).toEqual([]);
  });

  it.each([
    ['npm', '      - run: npm ci'],
    ['npm', '      - run: npm run build -w app'],
    ['npm', '      - run: npm install --ignore-scripts'],
    ['npx', '      - run: npx vite build'],
    ['npx', '      - run: npx firebase deploy'],
    ['runtime', '      - run: node tools/x.mjs'],
    ['runtime', '      - run: pnpm install'],
    ['runtime', '      - run: yarn build'],
    ['runtime', '      - run: bun run build'],
    ['local action', '      - uses: ./.github/actions/x'],
  ])('reports the %s rule for "%s"', (rule, line) => {
    expect(findings(line)).toEqual([`${rule}: ${line.trim()}`]);
  });
});

describe('the jobs with the deploy identity', () => {
  it('are job production of deploy.yml and jobs pr and review of preview.yml', () => {
    expect(identityJobs.map((job) => job.id)).toEqual(['deploy.yml production', 'preview.yml pr', 'preview.yml review']);
  });

  it.each(identityJobs)('$id installs without package scripts and runs no build', ({ body }) => {
    expect(findings(body)).toEqual([]);
  });

  it('get no predeploy and no postdeploy hook from firebase.json', () => {
    expect(readFileSync(resolve(root, 'firebase.json'), 'utf8')).not.toMatch(/"(pre|post)deploy"\s*:/);
  });
});

describe('the concurrency group review of preview.yml', () => {
  const preview = workflows.find((workflow) => workflow.file === 'preview.yml');

  it('sits at workflow level', () => {
    const block = /^concurrency:\n((?: {2}.*\n)+)/m.exec(preview?.head ?? '')?.[1] ?? '';
    expect(groupOf(block, 2)).toMatch(/^review$|'review'/);
  });

  it('is named by no job', () => {
    const named = (preview?.jobs ?? []).filter((job) => /^['"]?review['"]?$/.test(groupOf(job.body, 6))).map((job) => job.name);
    expect(preview?.jobs.length).toBeGreaterThan(0);
    expect(named).toEqual([]);
  });
});

describe('the update cooldown of dependabot.yml', () => {
  it('covers at least one ecosystem', () => {
    expect(ecosystems.length).toBeGreaterThan(0);
  });

  it.each(ecosystems)('ecosystem $name waits at least 7 days', ({ entry }) => {
    const days = /^ {4}cooldown:\n(?: {6}.*\n)*? {6}default-days: (\d+)\s*$/m.exec(entry)?.[1];
    expect(Number(days)).toBeGreaterThanOrEqual(7);
  });
});
