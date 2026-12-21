import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { SessionLine } from './SessionLine.tsx';

test('SessionLine shows the position label above the current station', () => {
  render(<SessionLine marks={[]} total={18} at={6} line="items" />);
  expect(screen.getByText('7 of 18')).toBeDefined();
});

test('SessionLine marks a pass green, an again red and a skip with no mark', () => {
  render(<SessionLine marks={['pass', 'again', null]} total={5} at={3} line="items" />);
  const stations = within(screen.getByRole('list')).getAllByRole('listitem');
  expect(stations.map((station) => station.getAttribute('data-state'))).toEqual(['done', 'done', 'done', 'current', 'upcoming']);
  expect(stations.map((station) => station.getAttribute('data-mark'))).toEqual(['pass', 'again', null, null, null]);
});

test('SessionLine shows the mark of the current station after its verdict', () => {
  render(<SessionLine marks={['pass', 'again']} total={3} at={1} line="grammar" />);
  const stations = screen.getAllByRole('listitem');
  expect(stations[1]?.getAttribute('data-state')).toBe('current');
  expect(stations[1]?.getAttribute('data-mark')).toBe('again');
});

test('SessionLine shows a window of 17 stations on a long line', () => {
  render(<SessionLine marks={[]} total={34} at={20} line="items" />);
  expect(screen.getAllByRole('listitem')).toHaveLength(17);
  expect(screen.getByRole('list').getAttribute('data-fade')).toBe('start end');
  expect(screen.getByRole('list').hasAttribute('data-compact')).toBe(false);
});

test('SessionLine fades only the side with hidden stations', () => {
  render(<SessionLine marks={[]} total={34} at={2} line="items" />);
  expect(screen.getByRole('list').getAttribute('data-fade')).toBe('end');
});

test('SessionLine shows every station when finished', () => {
  render(<SessionLine marks={[]} total={34} at={null} line="items" />);
  expect(screen.getAllByRole('listitem')).toHaveLength(34);
  expect(screen.getByRole('list').hasAttribute('data-compact')).toBe(true);
  expect(screen.getByRole('list').hasAttribute('data-fade')).toBe(false);
  expect(screen.queryByText('35 of 34')).toBeNull();
});

test('SessionLine keeps the compact size up to 60 stations', () => {
  render(<SessionLine marks={[]} total={60} at={null} line="items" />);
  expect(screen.getByRole('list').getAttribute('data-compact')).toBe('');
});

test('SessionLine shrinks the finished line above 60 stations', () => {
  render(<SessionLine marks={[]} total={61} at={null} line="items" />);
  expect(screen.getByRole('list').getAttribute('data-compact')).toBe('tiny');
});

test('SessionLine shows a short finished line at full size', () => {
  render(<SessionLine marks={[]} total={5} at={null} line="items" />);
  expect(screen.getAllByRole('listitem')).toHaveLength(5);
  expect(screen.getByRole('list').hasAttribute('data-compact')).toBe(false);
});

const edges = (): (string | null)[] => screen.getAllByRole('listitem').map((station) => station.getAttribute('data-edge'));

test('SessionLine marks the first and the last station of the session as line edges', () => {
  render(<SessionLine marks={[]} total={4} at={0} line="items" />);
  expect(edges()).toEqual(['start', null, null, 'end']);
});

test('SessionLine marks a single station as both edges', () => {
  render(<SessionLine marks={[]} total={1} at={0} line="items" />);
  expect(edges()).toEqual(['start end']);
});

test('SessionLine marks no edge on a window inside a long line', () => {
  render(<SessionLine marks={[]} total={34} at={20} line="items" />);
  expect(edges().every((edge) => edge === null)).toBe(true);
});

test('SessionLine marks the last station as the edge at the end of a long line', () => {
  render(<SessionLine marks={[]} total={34} at={33} line="items" />);
  const shown = edges();
  expect(shown[0]).toBeNull();
  expect(shown.at(-1)).toBe('end');
});

test('ViewFrame renders the band action', () => {
  render(<ViewFrame title="Missing word" action={<button type="button">End</button>} />);
  expect(within(screen.getByRole('banner')).getByRole('button', { name: 'End' })).toBeDefined();
});

test('SessionLine takes the translations line', () => {
  render(<SessionLine marks={[]} total={3} at={0} line="translations" />);
  expect(screen.getByRole('list').getAttribute('data-line')).toBe('translations');
});
