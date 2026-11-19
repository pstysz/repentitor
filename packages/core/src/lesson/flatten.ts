type ParagraphElement = {
  readonly textRun?: { readonly content: string; readonly textStyle: { readonly bold?: boolean } };
  readonly horizontalRule?: object;
  readonly inlineObjectElement?: object;
};

type Paragraph = {
  readonly elements: readonly ParagraphElement[];
  readonly paragraphStyle: { readonly namedStyleType?: string };
  readonly bullet?: { readonly listId: string; readonly nestingLevel?: number };
};

type StructuralElement = {
  readonly paragraph?: Paragraph;
  readonly table?: { readonly tableRows: readonly { readonly tableCells: readonly { readonly content: readonly StructuralElement[] }[] }[] };
  readonly sectionBreak?: object;
};

export type GoogleDoc = { readonly body: { readonly content: readonly StructuralElement[] } };

type Piece = { text: string; bold: boolean };

const headingLevel = (style: string | undefined): number => {
  if (style === 'TITLE') return 1;
  const match = style?.match(/^HEADING_([1-6])$/);
  return match ? Number(match[1]) : 0;
};

const wrapBold = (text: string): string =>
  text
    .split('\n')
    .map((line) => {
      const core = line.trim();
      if (core === '') return line;
      const lead = line.slice(0, line.length - line.trimStart().length);
      const trail = line.slice(line.trimEnd().length);
      return `${lead}**${core}**${trail}`;
    })
    .join('\n');

const toPiece = (element: ParagraphElement, heading: boolean): Piece => {
  if (element.textRun) return { text: element.textRun.content, bold: !heading && element.textRun.textStyle.bold === true };
  return { text: element.horizontalRule ? '---' : '', bold: false };
};

const mergePieces = (pieces: readonly Piece[]): Piece[] => {
  const merged: Piece[] = [];
  for (const piece of pieces) {
    const last = merged.at(-1);
    if (piece.text === '') continue;
    if (last?.bold === piece.bold) last.text += piece.text;
    else merged.push({ ...piece });
  }
  return merged;
};

const flattenParagraph = (paragraph: Paragraph): string => {
  const level = headingLevel(paragraph.paragraphStyle.namedStyleType);
  const pieces = mergePieces(paragraph.elements.map((element) => toPiece(element, level > 0)));
  const last = pieces.at(-1);
  if (last?.text.endsWith('\n')) last.text = last.text.slice(0, -1);
  const text = pieces
    .map(({ text, bold }) => {
      const lines = text.replaceAll('\u000b', '\n');
      return bold ? wrapBold(lines) : lines;
    })
    .join('');
  if (text === '') return '\n';
  const list = paragraph.bullet ? `${'  '.repeat(paragraph.bullet.nestingLevel ?? 0)}- ` : '';
  const heading = level > 0 ? `${'#'.repeat(level)} ` : '';
  return `${list}${heading}${text}\n`;
};

const flattenCell = (content: readonly StructuralElement[]): string => flattenContent(content).replace(/\n$/, '').replaceAll('\n', ' ');

const flattenBlock = (block: StructuralElement): string => {
  if (block.paragraph) return flattenParagraph(block.paragraph);
  if (block.table) return block.table.tableRows.map((row) => `| ${row.tableCells.map((cell) => flattenCell(cell.content)).join(' | ')} |\n`).join('');
  return '';
};

const flattenContent = (content: readonly StructuralElement[]): string => content.map(flattenBlock).join('');

export const flattenDoc = (doc: GoogleDoc): string => flattenContent(doc.body.content);
