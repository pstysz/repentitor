import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { SkipDialog } from './SkipDialog.tsx';

test('shows no Remove this task without onRemove', () => {
  render(
    <LanguageProvider>
      <SkipDialog open line="items" onSkip={vi.fn()} onCancel={vi.fn()} />
    </LanguageProvider>,
  );
  expect(screen.getByRole('button', { name: 'Skip in this session' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Remove this task' })).toBeNull();
});
