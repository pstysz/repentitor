import { type KeyboardEvent, type RefCallback, type RefObject, useCallback } from 'react';

type PressProps = {
  'aria-disabled': true | undefined;
  onClick: (() => void) | undefined;
  onKeyDown: (event: KeyboardEvent) => void;
};

export const ignoreHeldEnter = (event: KeyboardEvent): void => {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
};

export const pressProps = (off: boolean, press: () => void): PressProps => ({
  'aria-disabled': off || undefined,
  onClick: off ? undefined : press,
  onKeyDown: ignoreHeldEnter,
});

export function useFocusFallback(target: RefObject<HTMLElement | null>): RefCallback<HTMLElement> {
  return useCallback(
    (node) => () => {
      if (document.activeElement === node) target.current?.focus();
    },
    [target],
  );
}
