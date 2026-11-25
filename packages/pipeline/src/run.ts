import { flattenDoc, type GoogleDoc } from '@repentitor/core/lesson/flatten';
import { hashSection } from '@repentitor/core/lesson/hash';
import { splitSections } from '@repentitor/core/lesson/split';
import { type CodeFields, codeFields } from './request.ts';

type Section = ReturnType<typeof splitSections>['sections'][number];

export const HOLD_AFTER = 3;

export type SectionState = { hash?: string; notImported?: true; failures?: { hash: string; count: number } };

export type SourceState = { sections: Record<string, SectionState> };

export type PlannedSection = { section: Section; fields: CodeFields; hash: string; change: 'new' | 'changed' };

export type Plan = {
  firstImport: boolean;
  send: PlannedSection[];
  unchanged: string[];
  empty: string[];
  notImported: string[];
  held: string[];
  state: SourceState;
};

type Skip = 'unchanged' | 'empty' | 'notImported' | 'held';

const skipOf = (section: Section, stored: SectionState | undefined, hash: string): Skip | undefined => {
  if (stored?.notImported) return 'notImported';
  if (section.chars === 0) return 'empty';
  const failures = stored?.failures;
  if (failures !== undefined && failures.count >= HOLD_AFTER && failures.hash === hash) return 'held';
  if (stored?.hash === hash) return 'unchanged';
  return undefined;
};

export const planRun = async (doc: GoogleDoc, state: SourceState, firstImportSize: number): Promise<Plan> => {
  const { sections, duplicates } = splitSections(flattenDoc(doc));
  if (duplicates.length > 0) throw new Error(`duplicate section headings: ${duplicates.join(', ')}`);
  const firstImport = Object.keys(state.sections).length === 0;
  const plan: Plan = { firstImport, send: [], unchanged: [], empty: [], notImported: [], held: [], state: { sections: { ...state.sections } } };
  const candidates: PlannedSection[] = [];
  for (const [index, section] of sections.entries()) {
    const stored = state.sections[section.id];
    const hash = await hashSection(section.text);
    const skip = skipOf(section, stored, hash);
    if (skip !== undefined) plan[skip].push(section.id);
    else candidates.push({ section, fields: codeFields(sections, index), hash, change: stored?.hash === undefined ? 'new' : 'changed' });
  }
  if (!firstImport) {
    plan.send = candidates;
    return plan;
  }
  candidates.sort((a, b) => b.fields.order - a.fields.order);
  plan.send = candidates.slice(0, firstImportSize);
  for (const { section } of candidates.slice(firstImportSize)) {
    plan.notImported.push(section.id);
    plan.state.sections[section.id] = { notImported: true };
  }
  return plan;
};
