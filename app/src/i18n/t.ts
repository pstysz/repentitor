import en from './en.json' with { type: 'json' };

export type MessageKey = keyof typeof en;

export function t(key: MessageKey): string {
  return en[key];
}
