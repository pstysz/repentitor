import type { ComponentType, JSX } from 'react';
import { Link, useLocation } from 'wouter';
import { useSession } from '../session.tsx';
import { LibraryIcon, ProfileIcon, ReviewIcon, TrainingIcon } from './icons.tsx';
import * as styles from './nav.css.ts';

export const tabs: readonly { path: string; label: string; icon: ComponentType }[] = [
  { path: '/training', label: 'Training', icon: TrainingIcon },
  { path: '/review', label: 'Review', icon: ReviewIcon },
  { path: '/library', label: 'Library', icon: LibraryIcon },
  { path: '/profile', label: 'Profile', icon: ProfileIcon },
];

function isActive(path: string, location: string): boolean {
  if (path === '/library' && location.startsWith('/lesson/')) return true;
  return location === path || location.startsWith(`${path}/`);
}

export function Nav(): JSX.Element | null {
  const [location] = useLocation();
  const { active } = useSession();
  if (active) return null;
  return (
    <nav className={styles.nav} aria-label="Main">
      <ul className={styles.list}>
        {tabs.map(({ path, label, icon: Icon }) => (
          <li key={path} className={styles.item}>
            <Link href={path} className={styles.tab} aria-current={isActive(path, location) ? 'page' : undefined}>
              <span className={styles.pill}>
                <Icon />
              </span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
