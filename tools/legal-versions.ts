import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isCalendarDate } from '@repentitor/core/store/ids';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';

export const USAGE = 'usage: node tools/legal-versions.ts --project <id> --domain <host>';
const FIELDS = ['policyVersion', 'termsVersion'];
const PATHS = { privacy: ['privacy/', 'privacy/pl/'], terms: ['terms/', 'terms/pl/'] } as const;
const metaPattern = /<meta name="legal-version" content="([^"]*)">/;

interface Page {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

interface Deps {
  db(projectId: string): Firestore;
  fetchText(url: string): Promise<Page>;
  log(line: string): void;
}

const versionOf = async (url: string, fetchText: Deps['fetchText']): Promise<string> => {
  const page = await fetchText(url);
  if (!page.ok) throw new Error(`${url} answered ${page.status}`);
  const version = metaPattern.exec(await page.text())?.[1];
  if (version === undefined) throw new Error(`${url} has no legal-version meta`);
  if (!isCalendarDate(version)) throw new Error(`${url} has the version "${version}", not in the YYYY-MM-DD form`);
  return version;
};

const textVersion = async (domain: string, [en, pl]: readonly [string, string], fetchText: Deps['fetchText']): Promise<string> => {
  const enVersion = await versionOf(`https://${domain}/${en}`, fetchText);
  const plVersion = await versionOf(`https://${domain}/${pl}`, fetchText);
  if (enVersion !== plVersion) throw new Error(`the versions of /${en} and /${pl} differ: ${enVersion} and ${plVersion}`);
  return enVersion;
};

export async function main(argv: string[], deps: Deps): Promise<number> {
  const { values } = parseArgs({ args: argv, strict: false, options: { project: { type: 'string' }, domain: { type: 'string' } } });
  const { project, domain } = values;
  if (typeof project !== 'string' || project === '' || typeof domain !== 'string' || domain === '') {
    deps.log(USAGE);
    return 2;
  }
  let policyVersion: string;
  let termsVersion: string;
  try {
    policyVersion = await textVersion(domain, PATHS.privacy, deps.fetchText);
    termsVersion = await textVersion(domain, PATHS.terms, deps.fetchText);
  } catch (error) {
    deps.log(error instanceof Error ? error.message : String(error));
    return 1;
  }
  await deps.db(project).doc(platformConfigPath()).set({ policyVersion, termsVersion }, { mergeFields: FIELDS });
  deps.log(`written: policyVersion ${policyVersion}, termsVersion ${termsVersion}`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), {
    db: (projectId) => getFirestore(initializeApp({ projectId })),
    fetchText: (url) => fetch(url),
    log: console.log,
  });
}
