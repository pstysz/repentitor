import type { SessionCard } from '@repentitor/core/session/card';
import type { TextPart } from '../lessons/caps.ts';

const GAP = '___';

const gapParts = (prompt: string, answer: string): string | TextPart[] => {
  const at = prompt.indexOf(GAP);
  if (at === -1) return prompt;
  const parts = [
    { text: prompt.slice(0, at), caps: false },
    { text: answer.toUpperCase(), caps: true },
    { text: prompt.slice(at + GAP.length), caps: false },
  ];
  return parts.filter((part) => part.text !== '');
};

export const revealOf = (card: SessionCard): string | TextPart[] => {
  if (card.type === 'vocab') return card.answer;
  if (card.reveal !== null) return card.reveal;
  if (card.type === 'gap' || card.type === 'choice') return gapParts(card.prompt, card.answer);
  return card.answer;
};
