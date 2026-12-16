import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { insetColumn } from '../frame/frame.css.ts';
import { BootError } from './BootError.tsx';

test('the boot error offers a reload', () => {
  render(<BootError />);
  expect(screen.getByText('The app could not start.')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
});

test('the boot error keeps its side margins clear of the side insets', () => {
  render(<BootError />);
  expect(screen.getByRole('alert').className).toBe(insetColumn);
});
