import { Tabs } from '@base-ui/react/tabs';
import { type JSX, useEffect, useRef, useState } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import * as form from '../views/form.css.ts';
import * as lesson from '../views/lesson.css.ts';
import { Accounts } from './Accounts.tsx';
import { AuditLog } from './AuditLog.tsx';
import * as styles from './admin.css.ts';
import { Controls } from './Controls.tsx';
import { Health } from './Health.tsx';
import { offlineLineId, PanelShown } from './pages.tsx';
import { ReportQueue } from './ReportQueue.tsx';
import { Statistics } from './Statistics.tsx';
import { Telemetry } from './Telemetry.tsx';

const TABS = ['statistics', 'telemetry', 'health', 'reports', 'accounts', 'controls', 'audit'] as const;

type Tab = (typeof TABS)[number];

function TabContent({ tab }: { tab: Tab }): JSX.Element {
  if (tab === 'audit') return <AuditLog />;
  if (tab === 'telemetry') return <Telemetry />;
  if (tab === 'controls') return <Controls />;
  if (tab === 'reports') return <ReportQueue />;
  if (tab === 'statistics') return <Statistics />;
  if (tab === 'accounts') return <Accounts />;
  return <Health />;
}

export function Admin(): JSX.Element {
  const t = useT();
  const online = useOnline();
  const [selected, setSelected] = useState<Tab>('audit');
  const selectedTab = useRef<HTMLElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the scroll follows the selected tab
  useEffect(() => {
    selectedTab.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selected]);

  return (
    <ViewFrame title={t('view.admin.title')} back="/profile" wide>
      <Tabs.Root value={selected} onValueChange={(value: Tab) => setSelected(value)}>
        <Tabs.List className={lesson.tabs}>
          {TABS.map((tab) => (
            <Tabs.Tab key={tab} value={tab} className={lesson.tab} ref={tab === selected ? selectedTab : undefined}>
              {t(`admin.tab.${tab}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <div role="status">
          {!online && (
            <p id={offlineLineId} className={form.status}>
              <span className={form.statusIcon}>
                <OfflineIcon />
              </span>
              {t('admin.offline')}
            </p>
          )}
        </div>
        {TABS.map((tab) => (
          <Tabs.Panel key={tab} value={tab} keepMounted={tab === 'audit'} className={styles.panel}>
            <PanelShown value={tab === selected}>
              <TabContent tab={tab} />
            </PanelShown>
          </Tabs.Panel>
        ))}
      </Tabs.Root>
    </ViewFrame>
  );
}
