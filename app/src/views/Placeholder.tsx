import type { JSX } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';

export function Placeholder(props: { title: string; back?: string }): JSX.Element {
  return <ViewFrame {...props} />;
}
