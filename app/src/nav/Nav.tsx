import type { ComponentType, JSX } from 'react';
import { Link, useLocation } from 'wouter';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData, useTimeZone } from '../learner/LearnerData.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { newAnswers, useSeen } from '../reports/seen.ts';
import { useSession } from '../session.tsx';
import { countsOf } from '../training/counts.ts';
import { hidden } from '../training/session.css.ts';
import { LibraryIcon, ProfileIcon, ProgressIcon, ReviewIcon, TrainingIcon } from './icons.tsx';
import * as styles from './nav.css.ts';

export const tabs: readonly { path: string; label: MessageKey; icon: ComponentType }[] = [
  { path: '/training', label: 'nav.training', icon: TrainingIcon },
  { path: '/review', label: 'nav.review', icon: ReviewIcon },
  { path: '/library', label: 'nav.library', icon: LibraryIcon },
  { path: '/progress', label: 'nav.progress', icon: ProgressIcon },
  { path: '/profile', label: 'nav.profile', icon: ProfileIcon },
];

function isActive(path: string, location: string): boolean {
  if (path === '/library' && location.startsWith('/lesson/')) return true;
  return location === path || location.startsWith(`${path}/`);
}

export function Nav(): JSX.Element | null {
  const [location] = useLocation();
  const { active } = useSession();
  const t = useT();
  const learner = useLearnerData();
  const timeZone = useTimeZone();
  const { uid, data: profile } = useProfile();
  const fresh = newAnswers(profile.answeredReports, useSeen(uid, profile.answeredReports));
  if (active) return null;
  const due = learner.status === 'loading' ? 0 : countsOf(learner.data, Date.now(), timeZone).due;
  return (
    <nav className={styles.nav} aria-label={t('nav.label')}>
      <ul className={styles.list}>
        {tabs.map(({ path, label, icon: Icon }) => {
          const current = isActive(path, location);
          return (
            <li key={path} className={styles.item}>
              <Link href={path} className={styles.tab} aria-current={current ? 'page' : undefined}>
                <span className={styles.pill}>
                  <Icon />
                  {path === '/review' && due > 0 && !current && (
                    <span className={styles.badge}>
                      <span className={hidden}>{`${t('nav.due')} `}</span>
                      {due}
                    </span>
                  )}
                  {path === '/profile' && fresh > 0 && (
                    <span className={styles.dot}>
                      <span className={hidden}>{t('nav.newAnswers')}</span>
                    </span>
                  )}
                </span>
                {t(label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
