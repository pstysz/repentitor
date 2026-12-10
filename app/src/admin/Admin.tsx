import { Tabs } from '@base-ui/react/tabs';
import { type JSX, useState } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import * as form from '../views/form.css.ts';
import * as lesson from '../views/lesson.css.ts';
import { AuditLog } from './AuditLog.tsx';
import * as styles from './admin.css.ts';

const TABS = ['statistics', 'telemetry', 'health', 'reports', 'accounts', 'controls', 'audit'] as const;

type Tab = (typeof TABS)[number];

export function Admin(): JSX.Element {
  const t = useT();
  const online = useOnline();
  const [selected, setSelected] = useState<Tab>('audit');

  return (
    <ViewFrame title={t('view.admin.title')} back="/profile" wide>
      <Tabs.Root value={selected} onValueChange={(value: Tab) => setSelected(value)}>
        <Tabs.List className={lesson.tabs}>
          {TABS.map((tab) => (
            <Tabs.Tab
              key={tab}
              value={tab}
              className={lesson.tab}
              onClick={(event) => event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}
            >
              {t(`admin.tab.${tab}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <div role="status">
          {!online && (
            <p className={form.status}>
              <span className={form.statusIcon}>
                <OfflineIcon />
              </span>
              {t('admin.offline')}
            </p>
          )}
        </div>
        {TABS.map((tab) => (
          <Tabs.Panel key={tab} value={tab} keepMounted={tab === 'audit'} className={styles.panel}>
            {tab === 'audit' ? <AuditLog /> : <Notice tone="info" title={t('comingLater.title')} />}
          </Tabs.Panel>
        ))}
      </Tabs.Root>
    </ViewFrame>
  );
}
