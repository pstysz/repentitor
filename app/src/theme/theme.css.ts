import { assignVars, createGlobalTheme, createGlobalThemeContract, globalStyle } from '@vanilla-extract/css';
import { tokens } from './tokens.generated.ts';

type Groups = Record<string, Record<string, string | number>>;
type StringGroups<T extends Groups> = { [G in keyof T]: { [P in keyof T[G]]: string } };

function stringGroups<T extends Groups>(groups: T): StringGroups<T> {
  return Object.fromEntries(
    Object.entries(groups).map(([name, group]) => [name, Object.fromEntries(Object.entries(group).map(([key, value]) => [key, String(value)]))]),
  ) as StringGroups<T>;
}

const theme = {
  color: tokens.colors.light,
  space: tokens.spacing,
  radius: tokens.rounded,
  type: stringGroups(tokens.typography),
  layout: tokens.layout,
};

export const vars = createGlobalThemeContract(theme, (_value, path) => path.join('-'));

createGlobalTheme(':root', vars, theme);

globalStyle(':root', {
  colorScheme: 'light dark',
  '@media': {
    '(prefers-color-scheme: dark)': { vars: assignVars(vars.color, tokens.colors.dark) },
  },
});
