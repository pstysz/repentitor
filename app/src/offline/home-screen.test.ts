import { expect, test } from 'vitest';
import { needsHomeScreenCard } from './home-screen.ts';

const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';

test('iPhone Safari needs the card', () => {
  expect(needsHomeScreenCard({ userAgent: iPhone, maxTouchPoints: 5 }, false)).toBe(true);
});

test('iPhone with navigator.standalone does not', () => {
  expect(needsHomeScreenCard({ userAgent: iPhone, maxTouchPoints: 5, standalone: true }, false)).toBe(false);
});

test('iPhone with the standalone display does not', () => {
  expect(needsHomeScreenCard({ userAgent: iPhone, maxTouchPoints: 5 }, true)).toBe(false);
});

test('iPad that reports as Macintosh with 5 touch points does', () => {
  expect(needsHomeScreenCard({ userAgent: mac, maxTouchPoints: 5 }, false)).toBe(true);
});

test('desktop Mac with 0 touch points does not', () => {
  expect(needsHomeScreenCard({ userAgent: mac, maxTouchPoints: 0 }, false)).toBe(false);
});

test('Android Chrome does not', () => {
  expect(needsHomeScreenCard({ userAgent: android, maxTouchPoints: 5 }, false)).toBe(false);
});
