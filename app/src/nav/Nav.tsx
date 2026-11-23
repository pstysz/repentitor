import type { ComponentType, JSX } from 'react';
import { Link, useLocation } from 'wouter';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useSession } from '../session.tsx';
import { LibraryIcon, ProfileIcon, ReviewIcon, TrainingIcon } from './icons.tsx';
import * as styles from './nav.css.ts';

export const tabs: readonly { path: string; label: MessageKey; icon: ComponentType }[] = [
  { path: '/training', label: 'nav.training', icon: TrainingIcon },
  { path: '/review', label: 'nav.review', icon: ReviewIcon },
  { path: '/library', label: 'nav.library', icon: LibraryIcon },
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
  if (active) return null;
  return (
    <nav className={styles.nav} aria-label={t('nav.label')}>
      <ul className={styles.list}>
        {tabs.map(({ path, label, icon: Icon }) => (
          <li key={path} className={styles.item}>
            <Link href={path} className={styles.tab} aria-current={isActive(path, location) ? 'page' : undefined}>
              <span className={styles.pill}>
                <Icon />
              </span>
              {t(label)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
