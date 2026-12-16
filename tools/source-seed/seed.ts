import { docLinkPath, sourcePath } from '@repentitor/core/store/paths';
import type { SectionState } from '@repentitor/pipeline/run';

export const PLACEHOLDER = 'legacy';

export type RefusalInput = {
  readonly uid: string;
  readonly key: string;
  readonly stored: Readonly<Record<string, unknown>> | undefined;
  readonly docLinkExists: boolean;
  readonly sourceIds: readonly string[];
};

export const seedStates = (lessonIds: readonly string[]): Record<string, SectionState> =>
  Object.fromEntries(lessonIds.map((id) => [id, { hash: PLACEHOLDER }]));

export const missingStates = (
  planned: Readonly<Record<string, SectionState>>,
  stored: Readonly<Record<string, SectionState>> | undefined,
): Record<string, SectionState> => Object.fromEntries(Object.entries(planned).filter(([id]) => !Object.hasOwn(stored ?? {}, id)));

export const refusalOf = ({ uid, key, stored, docLinkExists, sourceIds }: RefusalInput): string | null => {
  const path = sourcePath(uid, key);
  const extra = Object.keys(stored ?? {}).filter((field) => field !== 'sections');
  if (extra.length > 0) return `${path}: the source holds ${extra.join(', ')}, so it is not the seed's own write and the seed does not touch it`;
  if (docLinkExists) return `${docLinkPath(key)}: a Doc link entry exists for this Doc`;
  const other = sourceIds.filter((id) => id !== key);
  if (other.length > 0) return `${path}: the account has another source, ${other.join(', ')}`;
  return null;
};
