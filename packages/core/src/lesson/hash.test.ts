import { describe, expect, test } from 'vitest';
import source from '../../../../seed/source.json' with { type: 'json' };
import { hashSection } from './hash.ts';
import { splitSections } from './split.ts';

const { sections } = splitSections(source.lines.join('\n'));

describe('hashSection', () => {
  test('matches the Python hashes of the source fixture', async () => {
    const hashes = await Promise.all(sections.map((s) => hashSection(s.text)));
    expect(hashes).toEqual(['1e9632775a7a7514', '089805e69dd24064', 'f48bff0c7845d042', 'e93508544cac4f83']);
  });

  test('returns 16 lowercase hex characters', async () => {
    expect(await hashSection('anything')).toMatch(/^[0-9a-f]{16}$/);
  });
});
