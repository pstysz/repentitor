import { IntlMessageFormat } from 'intl-messageformat';
import { type Catalog, catalogs, type MessageKey } from './catalogs.ts';
import en from './en.json' with { type: 'json' };

export type Translate = (key: MessageKey, values?: Record<string, string | number | Date>) => string;

export function createTranslate(language: string, catalog: Catalog = catalogs[language] ?? {}): Translate {
  const formatters = new Map<MessageKey, IntlMessageFormat>();
  return (key, values) => {
    let formatter = formatters.get(key);
    if (formatter === undefined) {
      formatter = new IntlMessageFormat(catalog[key] ?? en[key], language);
      formatters.set(key, formatter);
    }
    return String(formatter.format(values));
  };
}
