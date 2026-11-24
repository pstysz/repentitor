import { catalogs } from './catalogs.ts';
import { pickLanguage } from './language.ts';

export function browserLanguage(): string {
  const browser = navigator.languages.length ? navigator.languages : [navigator.language];
  return pickLanguage(undefined, browser, Object.keys(catalogs));
}
