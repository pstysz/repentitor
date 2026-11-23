import type { JSX } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';

export function ComingLater(props: { title: string; back?: string }): JSX.Element {
  return (
    <ViewFrame {...props}>
      <p>Coming later</p>
    </ViewFrame>
  );
}
