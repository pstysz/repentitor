import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IntlMessageFormat } from 'intl-messageformat';

/**
 * @param {string} dir folder of `<language>.json` catalogs, `en.json` is the reference
 * @returns {string[]} one line per problem, empty when the catalogs are clean
 */
export function checkCatalogs(dir) {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();
  /** @type {Record<string, Record<string, unknown> | undefined>} */
  const catalogs = {};
  for (const file of files) {
    try {
      catalogs[file] = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch {
      catalogs[file] = undefined;
    }
  }
  const reference = Object.keys(catalogs['en.json'] ?? {});
  /** @type {string[]} */
  const errors = [];
  for (const file of files) {
    const catalog = catalogs[file];
    if (catalog === undefined) {
      errors.push(`${file}: not valid JSON`);
      continue;
    }
    const keys = Object.keys(catalog);
    errors.push(
      ...reference.filter((key) => !keys.includes(key)).map((key) => `${file}: missing key ${key}`),
      ...keys.filter((key) => !reference.includes(key)).map((key) => `${file}: extra key ${key}`),
    );
    for (const [key, message] of Object.entries(catalog)) {
      if (typeof message !== 'string') {
        errors.push(`${file}: ${key} is not a string`);
        continue;
      }
      try {
        new IntlMessageFormat(message, file.slice(0, -'.json'.length));
      } catch (error) {
        errors.push(`${file}: ${key} does not parse: ${/** @type {Error} */ (error).message}`);
      }
    }
  }
  return errors;
}

/** @returns {boolean} */
function isMainModule() {
  try {
    return realpathSync(/** @type {string} */ (process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const errors = checkCatalogs(join(root, 'app/src/i18n'));
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
}
