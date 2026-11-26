import type { SessionCard } from '@repentitor/core/session/card';

export const revealOf = (card: SessionCard): string => {
  if (card.type === 'vocab') return card.answer;
  if (card.reveal !== null) return card.reveal;
  if (card.type === 'gap' || card.type === 'choice') return card.prompt.replace('___', card.answer.toUpperCase());
  return card.answer;
};
