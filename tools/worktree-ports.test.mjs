import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadLayers } from './flow/config.mjs';
import { cli, javaEnv, portClash, slotConfig } from './worktree-ports.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const firebase = JSON.parse(readFileSync(join(repo, 'firebase.json'), 'utf8'));
const flowConfig = JSON.parse(readFileSync(join(repo, 'flow.config.json'), 'utf8'));
const config = loadLayers({ project: join(repo, 'flow.config.json') });

describe('slotConfig', () => {
  it('moves every emulator port', () => {
    const moved = slotConfig(firebase, 2, 10);
    expect(moved.emulators.auth.port).toBe(9119);
    expect(moved.emulators.firestore.port).toBe(8100);
    expect(moved.emulators.firestore.websocketPort).toBe(9170);
    expect(moved.emulators.functions.port).toBe(5021);
    expect(moved.emulators.hosting.port).toBe(5022);
    expect(moved.emulators.hub.port).toBe(4420);
    expect(moved.emulators.logging.port).toBe(4520);
    expect(moved.emulators.singleProjectMode).toBe(true);
    expect(moved.emulators.ui).toEqual({ enabled: false });
  });

  it('moves an emulator added later', () => {
    const moved = slotConfig({ emulators: { storage: { port: 9199 } } }, 2, 10);
    expect(moved.emulators.storage.port).toBe(9219);
  });

  it('keeps a hub port that firebase.json sets', () => {
    const moved = slotConfig({ emulators: { hub: { port: 4000 } } }, 2, 10);
    expect(moved.emulators.hub.port).toBe(4020);
  });

  it('leaves its input unchanged', () => {
    const before = structuredClone(firebase);
    slotConfig(firebase, 3, 10);
    expect(firebase).toEqual(before);
  });
});

describe('portClash', () => {
  it('finds no clash in the real firebase.json', () => {
    expect(portClash(firebase, config.slotCap, flowConfig.emulatorPortStep)).toBeUndefined();
  });

  it('finds a shared port', () => {
    expect(portClash(firebase, config.slotCap, 100)).toBe(4500);
  });
});

describe('javaEnv', () => {
  /** @type {string} */
  let root;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'worktree-ports-java-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('sets JENV_VERSION from the version file', () => {
    writeFileSync(join(root, '.java-version'), '25.0\n');
    expect(javaEnv({ PATH: '/bin' }, root)).toEqual({ PATH: '/bin', JENV_VERSION: '25.0' });
  });

  it('keeps a JENV_VERSION that is set', () => {
    writeFileSync(join(root, '.java-version'), '25.0\n');
    expect(javaEnv({ JENV_VERSION: '21.0' }, root)).toEqual({ JENV_VERSION: '21.0' });
  });

  it('leaves the env unchanged without the version file', () => {
    expect(javaEnv({ PATH: '/bin' }, root)).toEqual({ PATH: '/bin' });
  });
});

describe('cli', () => {
  /** @type {string} */
  let root;
  /** @type {string[]} */
  let lines;
  /** @type {string[][]} */
  let calls;
  /** @type {string[]} */
  let branch;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'worktree-ports-'));
    cpSync(join(repo, 'firebase.json'), join(root, 'firebase.json'));
    cpSync(join(repo, 'flow.config.json'), join(root, 'flow.config.json'));
    lines = [];
    calls = [];
    branch = ['chore/378-x'];
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const slotFile = () => join(root, '.emulator-slot.json');
  const lockFile = () => join(root, 'common', 'flow', 'locks', 'emulator.json');

  /**
   * @param {string[]} argv
   * @param {Record<string, string>} env
   * @param {(args: string[]) => number} [runner]
   */
  function run(argv, env, runner = () => 0) {
    return cli(argv, {
      env,
      root,
      log: (line) => lines.push(line),
      read: (command) => (command[1] === 'branch' ? (branch[0] ?? '') : join(root, 'common')),
      runner: (args) => {
        calls.push(args);
        return runner(args);
      },
    });
  }

  it('setup writes the slot file for FLOW_SLOT 3', () => {
    expect(run(['setup'], { FLOW_SLOT: '3' })).toBe(0);
    expect(JSON.parse(readFileSync(slotFile(), 'utf8'))).toEqual({ slot: 3 });
  });

  it.each([undefined, '0', 'x', String(config.slotCap + 1)])('setup removes the slot file and exits 0 for FLOW_SLOT %s', (value) => {
    writeFileSync(slotFile(), '{"slot":3}\n');
    const env = value === undefined ? {} : { FLOW_SLOT: value };
    expect(run(['setup'], env)).toBe(0);
    expect(existsSync(slotFile())).toBe(false);
    expect(lines).toEqual(['no slot: emulator runs take the lock']);
  });

  it('setup takes the slotCap of the local file as the cap for FLOW_SLOT', () => {
    const slot = config.slotCap + 1;
    mkdirSync(join(root, 'common', 'flow'), { recursive: true });
    writeFileSync(join(root, 'common', 'flow', 'config.json'), JSON.stringify({ slotCap: slot }));
    expect(run(['setup'], { FLOW_SLOT: String(slot) })).toBe(0);
    expect(JSON.parse(readFileSync(slotFile(), 'utf8'))).toEqual({ slot });
  });

  it('exec runs firebase with the composed config', () => {
    writeFileSync(slotFile(), '{"slot":2}\n');
    expect(run(['exec', 'emulators:exec', '--only', 'auth', 'vitest run'], {})).toBe(0);
    expect(calls).toEqual([['--config', 'firebase.worktree.json', 'emulators:exec', '--only', 'auth', 'vitest run']]);
    const composed = JSON.parse(readFileSync(join(root, 'firebase.worktree.json'), 'utf8'));
    expect(composed.emulators.auth.port).toBe(9119);
    expect(existsSync(lockFile())).toBe(false);
  });

  it('exec takes the emulator lock without a slot file', () => {
    /** @type {unknown} */
    let held;
    expect(
      run(['exec', 'emulators:exec', 'x'], {}, () => {
        held = JSON.parse(readFileSync(lockFile(), 'utf8'));
        return 0;
      }),
    ).toBe(0);
    expect(calls).toEqual([['emulators:exec', 'x']]);
    expect(held).toMatchObject({ issue: 378, branch: 'chore/378-x' });
    expect(existsSync(lockFile())).toBe(false);
  });

  it('exec-default-ports keeps firebase.json and takes the emulator lock with a slot file', () => {
    writeFileSync(slotFile(), '{"slot":2}\n');
    /** @type {unknown} */
    let held;
    expect(
      run(['exec-default-ports', 'emulators:exec', 'x'], {}, () => {
        held = JSON.parse(readFileSync(lockFile(), 'utf8'));
        return 0;
      }),
    ).toBe(0);
    expect(calls).toEqual([['emulators:exec', 'x']]);
    expect(held).toMatchObject({ issue: 378, branch: 'chore/378-x' });
    expect(existsSync(join(root, 'firebase.worktree.json'))).toBe(false);
    expect(existsSync(lockFile())).toBe(false);
  });

  it('exec records no issue for a branch without a number', () => {
    branch = ['chore/slug'];
    /** @type {unknown} */
    let held;
    run(['exec', 'emulators:exec'], {}, () => {
      held = JSON.parse(readFileSync(lockFile(), 'utf8'));
      return 0;
    });
    expect(held).toMatchObject({ issue: null, branch: 'chore/slug' });
  });

  it('exec passes the exit code of firebase', () => {
    expect(run(['exec', 'emulators:exec'], {}, () => 7)).toBe(7);
    writeFileSync(slotFile(), '{"slot":1}\n');
    expect(run(['exec', 'emulators:exec'], {}, () => 3)).toBe(3);
  });
});

describe('package scripts', () => {
  /** @type {Record<string, string>} */
  const scripts = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).scripts;

  it.each(Object.entries(scripts).filter(([, text]) => text.includes('emulators:exec')))(
    '%s runs the emulators through the runner',
    (_name, text) => {
      expect(text).toContain('node tools/worktree-ports.mjs exec');
    },
  );

  it('test:e2e keeps the default ports through exec-default-ports', () => {
    expect(scripts['test:e2e']).toContain('node tools/worktree-ports.mjs exec-default-ports emulators:exec');
  });
});
