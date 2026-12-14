import { useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import type { ModelAvailability } from '../model/ModelCalls.tsx';
import { localTime } from '../profile/reminders-text.ts';

export type Unavailable = Exclude<ModelAvailability, { status: 'on' }>;

export const canAsk = (availability: ModelAvailability): boolean => availability.status === 'on' || availability.status === 'wait';

export function useAvailabilityNote(prefix: 'hint' | 'check'): (availability: Unavailable) => string {
  const t = useT();
  const timeZone = useTimeZone();
  return (availability) => {
    switch (availability.status) {
      case 'wait':
        return t(`session.${prefix}.wait`, { time: localTime(availability.until, timeZone) });
      case 'offline':
        return t(`session.${prefix}.offline`);
      case 'off':
        return availability.service ? t('model.paused') : t(`session.${prefix}.off`);
    }
  };
}
