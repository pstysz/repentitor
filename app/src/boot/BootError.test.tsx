import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { BootError } from './BootError.tsx';

test('the boot error offers a reload', () => {
  render(<BootError />);
  expect(screen.getByText('The app could not start.')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
});
