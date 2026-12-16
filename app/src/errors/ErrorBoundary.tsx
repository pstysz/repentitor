import { Component, type JSX, type ReactNode } from 'react';
import { insetColumn } from '../frame/frame.css.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { Notice } from '../notices/Notice.tsx';
import { secondary } from '../theme/button.css.ts';
import type { Report } from './report.ts';

type Props = { children?: ReactNode; fallback: JSX.Element; onError: Report; resetKey?: string };
type State = { failed: boolean; resetKey: string | undefined };

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): State | null {
    return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey };
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError(error);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function ErrorNotice({ kind, bare = false }: { kind: 'view' | 'app'; bare?: boolean }): JSX.Element {
  const t = useT();
  return (
    <div className={bare ? undefined : insetColumn} role="alert">
      <Notice
        tone="bad"
        title={t(`error.${kind}.title`)}
        actions={
          <button type="button" className={secondary} onClick={() => location.reload()}>
            {t('error.reload')}
          </button>
        }
      />
    </div>
  );
}
