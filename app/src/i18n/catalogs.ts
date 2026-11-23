import type en from './en.json';

export type MessageKey = keyof typeof en;
export type Catalog = Partial<Record<MessageKey, string>>;

const modules = import.meta.glob<Catalog>('./*.json', { eager: true, import: 'default' });

export const catalogs: Readonly<Record<string, Catalog>> = Object.fromEntries(
  Object.entries(modules).map(([path, catalog]) => [path.replace(/^\.\/(.+)\.json$/, '$1'), catalog]),
);
