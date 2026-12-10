import type { JSX, ReactNode } from 'react';

type IconProps = { size?: number };

function Icon({ children, size = 16 }: { children: ReactNode; size?: number }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function AlertIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v4" />
      <path d="M12 17.5v.01" />
    </Icon>
  );
}

export function ClockIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Icon>
  );
}

export function PauseIcon({ size = 16 }: IconProps): JSX.Element {
  return (
    <Icon size={size}>
      <path d="M9 6v12" />
      <path d="M15 6v12" />
    </Icon>
  );
}

export function CrossIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M7 7l10 10" />
      <path d="M17 7L7 17" />
    </Icon>
  );
}

export function MinusIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M6 12h12" />
    </Icon>
  );
}

export function LinkIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </Icon>
  );
}

export function RefreshIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <path d="M20 4v4h-4" />
    </Icon>
  );
}

export function DashedCircleIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" strokeDasharray="3.5 3.5" />
    </Icon>
  );
}

export function RulerIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M4 16L16 4l4 4L8 20z" />
      <path d="M9 7l2 2" />
      <path d="M6 10l2 2" />
      <path d="M12 4l2 2" />
    </Icon>
  );
}
