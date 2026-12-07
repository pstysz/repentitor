import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, test, vi } from 'vitest';
import { main, USAGE } from './legal-versions.ts';

const DOMAIN = 'app.example.test';
const URLS = [`https://${DOMAIN}/privacy/`, `https://${DOMAIN}/privacy/pl/`, `https://${DOMAIN}/terms/`, `https://${DOMAIN}/terms/pl/`];

const page = (version: string | undefined): string =>
  `<!doctype html><html><head>${version === undefined ? '' : `<meta name="legal-version" content="${version}">`}<title>t</title></head><body></body></html>`;

const response = (body: string, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => body });

const site = (versions: Record<string, string | undefined>) => vi.fn(async (url: string) => response(page(versions[url])));

const fixture = () => {
  const set = vi.fn();
  const db = vi.fn().mockReturnValue({ doc: () => ({ set }) } as unknown as Firestore);
  const log = vi.fn();
  return { set, db, log };
};

const versions = (privacy: string, terms: string, overrides: Record<string, string | undefined> = {}) => ({
  [URLS[0] as string]: privacy,
  [URLS[1] as string]: privacy,
  [URLS[2] as string]: terms,
  [URLS[3] as string]: terms,
  ...overrides,
});

describe('legal-versions main', () => {
  test.each([[[]], [['--project', 'p']], [['--domain', DOMAIN]], [['--project', '', '--domain', DOMAIN]], [['--project', 'p', '--domain', '']]])(
    'returns 2 and prints the usage for %j',
    async (argv) => {
      const { db, log } = fixture();
      const fetchText = vi.fn();
      expect(await main(argv, { db, fetchText, log })).toBe(2);
      expect(log).toHaveBeenCalledWith(USAGE);
      expect(db).not.toHaveBeenCalled();
      expect(fetchText).not.toHaveBeenCalled();
    },
  );

  test('reads the four pages and writes the two versions once', async () => {
    const { set, db, log } = fixture();
    const fetchText = site(versions('2026-12-07', '2026-12-01'));
    expect(await main(['--project', 'p', '--domain', DOMAIN], { db, fetchText, log })).toBe(0);
    expect(fetchText.mock.calls.map(([url]) => url)).toEqual(URLS);
    expect(db).toHaveBeenCalledWith('p');
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({ policyVersion: '2026-12-07', termsVersion: '2026-12-01' }, { mergeFields: ['policyVersion', 'termsVersion'] });
    expect(log).toHaveBeenCalledWith('written: policyVersion 2026-12-07, termsVersion 2026-12-01');
  });

  test.each([
    ['privacy', URLS[1] as string],
    ['terms', URLS[3] as string],
  ])('refuses differing en and pl versions of the %s', async (_name, plUrl) => {
    const { set, db, log } = fixture();
    const fetchText = site(versions('2026-12-07', '2026-12-01', { [plUrl]: '2026-11-30' }));
    expect(await main(['--project', 'p', '--domain', DOMAIN], { db, fetchText, log })).toBe(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('differ'));
    expect(db).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  test.each(['2026-12-7', '26-12-07', 'latest', '2026-12-07T00:00', '', '2026-02-30', '2026-13-45'])('refuses the version "%s"', async (version) => {
    const { set, db, log } = fixture();
    const fetchText = site(versions(version, '2026-12-01'));
    expect(await main(['--project', 'p', '--domain', DOMAIN], { db, fetchText, log })).toBe(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('YYYY-MM-DD'));
    expect(db).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  test('refuses a page without the meta', async () => {
    const { set, db, log } = fixture();
    const fetchText = site(versions('2026-12-07', '2026-12-01', { [URLS[2] as string]: undefined }));
    expect(await main(['--project', 'p', '--domain', DOMAIN], { db, fetchText, log })).toBe(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(URLS[2] as string));
    expect(db).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  test('refuses a response that is not OK', async () => {
    const { set, db, log } = fixture();
    const fetchText = vi.fn(async (url: string) => (url === URLS[1] ? response('missing', 404) : response(page('2026-12-07'))));
    expect(await main(['--project', 'p', '--domain', DOMAIN], { db, fetchText, log })).toBe(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('404'));
    expect(db).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });
});
