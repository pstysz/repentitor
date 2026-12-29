import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ruleConstants } from '@repentitor/core/store/rules';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generate, HEADER, render } from './generate-rules.mjs';

/** @type {string} */
let root;
/** @type {string} */
let templatePath;
/** @type {string} */
let outputPath;

const constants = {
  fields: { a: ['schemaVersion', 'items'], b: ['schemaVersion', 'r'] },
  lists: { 'a:learner': ['items', 'schemaVersion'], versions: [1, 2] },
  scalars: {},
  patterns: {},
};

const withCap = { ...constants, scalars: { cap: 5 } };

const withPattern = { ...constants, patterns: { id: String.raw`^\d{2}$` } };

/** @param {import('@repentitor/core/store/rules').RuleConstants} ruleSet */
const constantNames = (ruleSet) => [...Object.keys(ruleSet.lists), ...Object.keys(ruleSet.scalars), ...Object.keys(ruleSet.patterns)];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'generate-rules-'));
  templatePath = join(root, 'firestore.rules.tmpl');
  outputPath = join(root, 'firestore.rules');
  writeFileSync(
    templatePath,
    `${constantNames(ruleConstants())
      .map((name) => `{{${name}}}`)
      .join('\n')}\n`,
  );
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('render', () => {
  it('renders a string list and a number list after the header line', () => {
    const output = render('fields {{a:learner}}\nversion in {{versions}}\n', constants);
    expect(output).toBe(`${HEADER}\nfields ['items', 'schemaVersion']\nversion in [1, 2]\n`);
  });

  it('renders a field reference as the bare field name', () => {
    const output = render("{{a:learner}} {{versions}} data.{{a.items}} '{{a,b.schemaVersion}}'", constants);
    expect(output).toBe(`${HEADER}\n['items', 'schemaVersion'] [1, 2] data.items 'schemaVersion'`);
  });

  it('throws on a field reference that its document lacks', () => {
    expect(() => render('{{a:learner}} {{versions}} {{a.r}}', constants)).toThrow('a.r: no such field');
  });

  it('throws on a shared field reference that one of its documents lacks', () => {
    expect(() => render('{{a:learner}} {{versions}} {{b,a.r}}', constants)).toThrow('a.r: no such field');
  });

  it('throws on a field reference to an unknown document', () => {
    expect(() => render('{{a:learner}} {{versions}} {{c.r}}', constants)).toThrow('c.r: no such field');
  });

  it('throws on an unknown placeholder with its name', () => {
    expect(() => render('{{a:learner}} {{versions}} {{a:required}}', constants)).toThrow('unknown placeholder a:required');
  });

  it('throws on an unused constant with its name', () => {
    expect(() => render('{{a:learner}}', constants)).toThrow('unused constant versions');
  });

  it('renders a scalar as the bare number', () => {
    const output = render('{{a:learner}} {{versions}} open <= {{cap}}', withCap);
    expect(output).toBe(`${HEADER}\n['items', 'schemaVersion'] [1, 2] open <= 5`);
  });

  it('throws on an unused scalar with its name', () => {
    expect(() => render('{{a:learner}} {{versions}}', withCap)).toThrow('unused constant cap');
  });

  it('repeats its text once per index below a scalar', () => {
    const output = render('{{a:learner}} {{versions}} x{{cap*: [#]}}', withCap);
    expect(output).toBe(`${HEADER}\n['items', 'schemaVersion'] [1, 2] x [0] [1] [2] [3] [4]`);
  });

  it('counts a repeat as a use of its scalar', () => {
    expect(() => render('{{a:learner}} {{versions}} {{cap*:#}}', withCap)).not.toThrow();
  });

  it('renders the empty string for a scalar of 0', () => {
    const output = render('{{a:learner}} {{versions}} x{{cap*: [#]}}', { ...constants, scalars: { cap: 0 } });
    expect(output).toBe(`${HEADER}\n['items', 'schemaVersion'] [1, 2] x`);
  });

  it('throws on a repeat of an unknown scalar with its name', () => {
    expect(() => render('{{a:learner}} {{versions}} {{nope*: #}}', constants)).toThrow('unknown placeholder nope*: #');
  });

  it('renders a pattern as a quoted string with each backslash doubled', () => {
    const output = render('{{a:learner}} {{versions}} {{id}}', withPattern);
    expect(output).toBe(`${HEADER}\n['items', 'schemaVersion'] [1, 2] ${String.raw`'^\\d{2}$'`}`);
  });

  it('throws on an unused pattern with its name', () => {
    expect(() => render('{{a:learner}} {{versions}}', withPattern)).toThrow('unused constant id');
  });

  it('throws on an unknown placeholder next to a pattern with its name', () => {
    expect(() => render('{{a:learner}} {{versions}} {{id}} {{nope}}', withPattern)).toThrow('unknown placeholder nope');
  });

  it('renders the required list of a document and the report cap from core', () => {
    const template = constantNames(ruleConstants())
      .map((name) => `${name} {{${name}}}\n`)
      .join('');
    const output = render(template, ruleConstants());
    expect(output).toContain("progress:required ['schemaVersion', 'updatedAt']\n");
    expect(output).toContain("statsSummary:required ['schemaVersion', 'at', 'streak', 'lastDay', 'due', 'hard']\n");
    expect(output).toContain('openReportCap 30\n');
    expect(output).toContain(String.raw`monthKey '^\\d{4}-(?:0[1-9]|1[0-2])$'`);
  });
});

describe('generate', () => {
  it('writes the rendered rules', () => {
    expect(generate({ templatePath, outputPath, check: false })).toBe(true);
    expect(readFileSync(outputPath, 'utf8')).toBe(render(readFileSync(templatePath, 'utf8'), ruleConstants()));
  });

  it('passes the check on a matching file', () => {
    generate({ templatePath, outputPath, check: false });
    expect(generate({ templatePath, outputPath, check: true })).toBe(true);
  });

  it('fails the check on a differing file and leaves it unchanged', () => {
    writeFileSync(outputPath, 'edited by hand\n');
    expect(generate({ templatePath, outputPath, check: true })).toBe(false);
    expect(readFileSync(outputPath, 'utf8')).toBe('edited by hand\n');
  });

  it('fails the check on a missing file and writes nothing', () => {
    expect(generate({ templatePath, outputPath, check: true })).toBe(false);
    expect(existsSync(outputPath)).toBe(false);
  });
});
