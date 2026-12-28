import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { LEGAL_PAGE_POLICY, policyMeta } from './content-policy.ts';
import en from './src/i18n/en.json' with { type: 'json' };
import pl from './src/i18n/pl.json' with { type: 'json' };
import { LEGAL_LANGUAGES, LEGAL_TEXTS, type LegalLanguage, type LegalText, legalHref, legalPath } from './src/legal/links.ts';
import { focusOffset, focusRing } from './src/theme/constants.ts';
import { tokens } from './src/theme/tokens.generated.ts';

type LegalPage = { fileName: string; source: string };
type Fragment = { version: string; body: string };

const catalogs = { en, pl };

const EMULATOR_VALUES = { controllerName: 'Emulator Controller', contactEmail: 'emulator@example.com' };
const VERSION_META = /^<meta name="legal-version" content="([^"]*)">\r?\n/;
const PLACEHOLDER = /%[A-Z0-9_]+%/;

function readFragment(fileName: string): string {
  return readFileSync(new URL(`./legal/${fileName}`, import.meta.url), 'utf8');
}

function controllerValues(env: Record<string, string | undefined>): typeof EMULATOR_VALUES {
  if (env.VITE_EMULATORS === '1') return EMULATOR_VALUES;
  const controllerName = env.LEGAL_CONTROLLER_NAME?.trim();
  const contactEmail = env.LEGAL_CONTACT_EMAIL?.trim();
  if (!controllerName || !contactEmail) throw new Error('LEGAL_CONTROLLER_NAME and LEGAL_CONTACT_EMAIL must be set for the legal pages.');
  return { controllerName, contactEmail };
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function parseFragment(fileName: string, source: string): Fragment {
  const meta = VERSION_META.exec(source);
  if (meta === null) throw new Error(`${fileName} must start with a legal-version meta line.`);
  const version = meta[1] ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(version)) throw new Error(`${fileName}: version "${version}" is not a YYYY-MM-DD date.`);
  return { version, body: source.slice(meta[0].length) };
}

const style = `
      :root { color-scheme: light dark; }
      body {
        margin: 0;
        background: ${tokens.colors.light.bg};
        color: ${tokens.colors.light.ink};
        font-family: ${tokens.typography.body.fontFamily};
        font-size: ${tokens.typography.body.fontSize};
        font-weight: ${tokens.typography.body.fontWeight};
        line-height: ${tokens.typography.body.lineHeight};
        font-variant-numeric: tabular-nums;
      }
      .column {
        max-width: ${tokens.layout['card-max']};
        margin: 0 auto;
        padding: 0 ${tokens.spacing['space-4']};
      }
      header, footer {
        display: flex;
        flex-wrap: wrap;
        gap: ${tokens.spacing['space-6']};
        padding: ${tokens.spacing['space-4']} 0;
      }
      header { border-bottom: 1px solid ${tokens.colors.light.rule}; }
      footer { border-top: 1px solid ${tokens.colors.light.rule}; color: ${tokens.colors.light['ink-2']}; }
      header a {
        display: inline-flex;
        align-items: center;
        min-height: ${tokens.layout.tap};
        color: ${tokens.colors.light['ink-2']};
        font-weight: ${tokens.typography.label.fontWeight};
      }
      a { color: inherit; }
      a:focus-visible { outline: ${focusRing} solid ${tokens.colors.light.focus}; outline-offset: ${focusOffset}; }
      h1 {
        font-size: ${tokens.typography.heading.fontSize};
        font-weight: ${tokens.typography.heading.fontWeight};
        line-height: ${tokens.typography.heading.lineHeight};
        letter-spacing: ${tokens.typography.heading.letterSpacing};
      }
      h2 {
        font-size: ${tokens.typography.title.fontSize};
        font-weight: ${tokens.typography.title.fontWeight};
        line-height: ${tokens.typography.title.lineHeight};
        letter-spacing: ${tokens.typography.title.letterSpacing};
        margin-top: ${tokens.spacing['space-6']};
      }
      @media (prefers-color-scheme: dark) {
        body {
          background: ${tokens.colors.dark.bg};
          color: ${tokens.colors.dark.ink};
        }
        header { border-color: ${tokens.colors.dark.rule}; }
        footer { border-color: ${tokens.colors.dark.rule}; color: ${tokens.colors.dark['ink-2']}; }
        header a { color: ${tokens.colors.dark['ink-2']}; }
        a:focus-visible { outline-color: ${tokens.colors.dark.focus}; }
      }
    `;

function wrapPage(text: LegalText, language: LegalLanguage, version: string, body: string): string {
  const catalog = catalogs[language];
  const title = escapeHtml(catalog[`legal.${text}`]);
  const otherLanguages = LEGAL_LANGUAGES.filter((other) => other !== language).map(
    (other) => `<a href="${legalHref(text, other)}" hreflang="${other}" lang="${other}">${escapeHtml(catalogs[other]['legal.languageName'])}</a>`,
  );
  return `<!doctype html>
<html lang="${language}">
  <head>
    <meta charset="UTF-8">
    ${policyMeta(LEGAL_PAGE_POLICY)}
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="legal-version" content="${version}">
    <title>${title}</title>
    <link rel="icon" href="/icon.svg" type="image/svg+xml">
    <style>${style}</style>
  </head>
  <body>
    <div class="column">
      <header>
        <a href="/">${escapeHtml(catalog['legal.back'])}</a>
        ${otherLanguages.join('\n        ')}
      </header>
      <main>
        <h1>${title}</h1>
${body}
      </main>
      <footer>${escapeHtml(catalog['legal.version'].replace('{version}', version))}</footer>
    </div>
  </body>
</html>
`;
}

export function legalPages(env: Record<string, string | undefined>, read = readFragment): LegalPage[] {
  const { controllerName, contactEmail } = controllerValues(env);
  const values = { '%LEGAL_CONTROLLER_NAME%': escapeHtml(controllerName), '%LEGAL_CONTACT_EMAIL%': escapeHtml(contactEmail) };
  return LEGAL_TEXTS.flatMap((text) => {
    const fragments = LEGAL_LANGUAGES.map((language) => {
      const fileName = `${text}.${language}.html`;
      return { language, fileName, ...parseFragment(fileName, read(fileName)) };
    });
    const versions = new Set(fragments.map((fragment) => fragment.version));
    if (versions.size > 1) throw new Error(`The en and pl versions of ${text} differ: ${[...versions].join(', ')}.`);
    return fragments.map(({ language, fileName, version, body }) => {
      const filled = Object.entries(values).reduce((page, [marker, value]) => page.replaceAll(marker, () => value), body);
      const left = PLACEHOLDER.exec(filled);
      if (left !== null) throw new Error(`${fileName} holds the unknown placeholder ${left[0]}.`);
      return { fileName: legalPath(text, language), source: wrapPage(text, language, version, filled) };
    });
  });
}

export function legalPagesPlugin(): Plugin {
  return {
    name: 'legal-pages',
    apply: 'build',
    generateBundle() {
      for (const page of legalPages(process.env)) this.emitFile({ type: 'asset', fileName: page.fileName, source: page.source });
    },
  };
}
