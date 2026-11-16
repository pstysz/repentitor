type Section = {
  readonly id: string;
  readonly kind: 'lesson' | 'homework';
  readonly number: number;
  readonly text: string;
  readonly chars: number;
};

type SplitResult = {
  readonly sections: readonly Section[];
  readonly preamble: string;
  readonly duplicates: readonly string[];
};

const HEADING = /^# (Lesson|HOMEWORK) (\d+)/;

const isPySpace = (code: number): boolean =>
  (code >= 0x09 && code <= 0x0d) ||
  (code >= 0x1c && code <= 0x20) ||
  code === 0x85 ||
  code === 0xa0 ||
  code === 0x1680 ||
  (code >= 0x2000 && code <= 0x200a) ||
  code === 0x2028 ||
  code === 0x2029 ||
  code === 0x202f ||
  code === 0x205f ||
  code === 0x3000;

const pyStrip = (s: string): string => {
  let start = 0;
  let end = s.length;
  while (start < end && isPySpace(s.charCodeAt(start))) start += 1;
  while (end > start && isPySpace(s.charCodeAt(end - 1))) end -= 1;
  return s.slice(start, end);
};

const toSection = (lines: readonly string[], match: RegExpMatchArray): Section => {
  const kind = match[1] === 'Lesson' ? 'lesson' : 'homework';
  const number = Number(match[2]);
  const text = pyStrip(lines.join('\n'));
  const newline = text.indexOf('\n');
  const body = newline === -1 ? '' : pyStrip(text.slice(newline + 1));
  return {
    id: `${kind === 'lesson' ? 'L' : 'H'}${String(number).padStart(2, '0')}`,
    kind,
    number,
    text,
    chars: [...body].length,
  };
};

const findDuplicates = (sections: readonly Section[]): string[] => {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of sections) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return [...duplicates];
};

export const splitSections = (text: string): SplitResult => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const preambleLines: string[] = [];
  const groups: { match: RegExpMatchArray; lines: string[] }[] = [];
  for (const line of lines) {
    const match = line.match(HEADING);
    if (match) groups.push({ match, lines: [line] });
    else (groups.at(-1)?.lines ?? preambleLines).push(line);
  }
  const sections = groups.map((g) => toSection(g.lines, g.match));
  const duplicates = findDuplicates(sections);
  return {
    sections: duplicates.length > 0 ? [] : sections,
    preamble: pyStrip(preambleLines.join('\n')),
    duplicates,
  };
};
