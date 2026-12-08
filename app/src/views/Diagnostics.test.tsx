import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import * as frame from '../frame/frame.css.ts';
import * as nav from '../nav/nav.css.ts';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { probe } from './diagnostics.css.ts';

const insets = { paddingTop: '59px', paddingRight: '0px', paddingBottom: '34px', paddingLeft: '0px' };

const rectOf = (x: number, y: number, width: number, height: number): DOMRect =>
  ({ x, y, top: y, left: x, bottom: y + height, right: x + width, width, height, toJSON: () => ({}) }) as DOMRect;

beforeEach(() => {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
    element.classList.contains(probe) ? (insets as CSSStyleDeclaration) : computed(element, pseudo),
  );
  vi.stubGlobal('innerWidth', 402);
  vi.stubGlobal('innerHeight', 874);
  vi.spyOn(window.screen, 'width', 'get').mockReturnValue(402);
  vi.spyOn(window.screen, 'height', 'get').mockReturnValue(874);
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: { height: 874, addEventListener: vi.fn(), removeEventListener: vi.fn() },
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: query === '(display-mode: standalone)' }),
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.classList.contains(frame.band)) return rectOf(0, 0, 402, 115);
    if (this.classList.contains(nav.nav)) return rectOf(0, 790, 402, 84);
    return rectOf(0, 0, 0, 0);
  });
});

afterEach(() => {
  Reflect.deleteProperty(window, 'visualViewport');
  Reflect.deleteProperty(window, 'matchMedia');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(): Promise<void> {
  history.replaceState(null, '', '#/diagnostics');
  render(<App learner={fakeLearner({ status: 'loading' })} auth={admin} profile={fakeProfile({ status: 'present', data: presentData })} />);
  await screen.findByRole('heading', { level: 1, name: 'Diagnostics' });
}

const shownFor = (name: string): string | null | undefined => screen.getByText(name, { selector: 'dt' }).nextElementSibling?.textContent;

test('the view shows each measured value', async () => {
  await open();
  expect(shownFor('safe-area-inset-top')).toBe('59px');
  expect(shownFor('safe-area-inset-right')).toBe('0px');
  expect(shownFor('safe-area-inset-bottom')).toBe('34px');
  expect(shownFor('safe-area-inset-left')).toBe('0px');
  expect(shownFor('innerWidth')).toBe('402');
  expect(shownFor('innerHeight')).toBe('874');
  expect(shownFor('screen.width')).toBe('402');
  expect(shownFor('screen.height')).toBe('874');
  expect(shownFor('visualViewport.height')).toBe('874');
  expect(shownFor('display-mode')).toBe('standalone');
  expect(shownFor('Band')).toBe('x 0, y 0, 402 × 115');
  expect(shownFor('Tab bar')).toBe('x 0, y 790, 402 × 84');
});

test('the view rounds fractional values to two decimals', async () => {
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: { height: 873.6666666666666, addEventListener: vi.fn(), removeEventListener: vi.fn() },
  });
  vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
    if (this.classList.contains(frame.band)) return rectOf(0, 0, 402, 115.33333);
    return rectOf(0, 0, 0, 0);
  });
  await open();
  expect(shownFor('visualViewport.height')).toBe('873.67');
  expect(shownFor('Band')).toBe('x 0, y 0, 402 × 115.33');
});

test('the view shows the no-value text without visualViewport and matchMedia', async () => {
  Reflect.deleteProperty(window, 'visualViewport');
  Reflect.deleteProperty(window, 'matchMedia');
  await open();
  expect(shownFor('visualViewport.height')).toBe('Not available');
  expect(shownFor('display-mode')).toBe('Not available');
});

test('a resize of the window reads the values again', async () => {
  await open();
  vi.stubGlobal('innerHeight', 700);
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
  expect(shownFor('innerHeight')).toBe('700');
});

test('the band holds Back to Profile', async () => {
  await open();
  const band = screen.getByRole('banner');
  expect(within(band).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
});
