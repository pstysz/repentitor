const CAPS_RUN = /\b[A-Z]{2,}(?:['’][A-Z]+)?(?:\s+[A-Z]{2,}(?:['’][A-Z]+)?)*\b/g;

export type TextPart = { text: string; caps: boolean };

export const capsParts = (text: string): TextPart[] => {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(CAPS_RUN)) {
    if (match.index > end) parts.push({ text: text.slice(end, match.index), caps: false });
    parts.push({ text: match[0], caps: true });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end), caps: false });
  return parts;
};
