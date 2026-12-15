import type { JSX, ReactNode } from 'react';

function Icon({ children, size = 24 }: { children: ReactNode; size?: number }): JSX.Element {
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

export function TrainingIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5v7l5.5-3.5z" />
    </Icon>
  );
}

export function ReviewIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M4 12a8 8 0 1 0 2.4-5.7" />
      <path d="M4 4v4h4" />
    </Icon>
  );
}

export function LibraryIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M5 4h4v16H5z" />
      <path d="M11 4h4v16h-4z" />
      <path d="M17 5l3 .8-3.6 14.5-3-.8" />
    </Icon>
  );
}

export function ProgressIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M5 20v-7M12 20V5M19 20v-10" />
      <path d="M3 20.5h18" />
    </Icon>
  );
}

export function ProfileIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </Icon>
  );
}

export function BackIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M15 5l-7 7 7 7" />
    </Icon>
  );
}

export function SearchIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </Icon>
  );
}

export function ChevronIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M9 5l7 7-7 7" />
    </Icon>
  );
}

export function ArrowIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Icon>
  );
}

export function PlusIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function OkIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" />
      <path d="M7.5 12.5l3 3 6-6.5" />
    </Icon>
  );
}

export function CheckIcon(): JSX.Element {
  return (
    <Icon size={16}>
      <path d="M5 12.5l4.5 4.5L19 7" strokeWidth="3" />
    </Icon>
  );
}

export function BadIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" />
      <path d="M9 9l6 6" />
      <path d="M15 9l-6 6" />
    </Icon>
  );
}

export function AlertIcon(): JSX.Element {
  return (
    <Icon size={16}>
      <path d="M12 4l9 16H3z" strokeWidth="3" />
      <path d="M12 10v4" strokeWidth="3" />
      <path d="M12 17.5v.5" strokeWidth="3" />
    </Icon>
  );
}

export function BanIcon(): JSX.Element {
  return (
    <Icon size={16}>
      <circle cx="12" cy="12" r="9" strokeWidth="3" />
      <path d="M5.6 5.6l12.8 12.8" strokeWidth="3" />
    </Icon>
  );
}

export function OfflineIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M8 19h9.5a4 4 0 0 0 1.3-7.8" />
      <path d="M15.6 7.6A6 6 0 0 0 6.1 10 4.5 4.5 0 0 0 5 18.7" />
      <path d="M3 3l18 18" />
    </Icon>
  );
}

export function StarIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
    </Icon>
  );
}

export function StarOffIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
      <path d="M3 3l18 18" />
    </Icon>
  );
}

export function FlagIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M5 21V4" />
      <path d="M5 4h12l-2.5 4 2.5 4H5" />
    </Icon>
  );
}

export function ClipIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.2 3.2 0 0 1 4.5 4.5L9.5 17a1.4 1.4 0 0 1-2-2L15 7.5" />
    </Icon>
  );
}

export function NewTabIcon(): JSX.Element {
  return (
    <Icon size={16}>
      <path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
      <path d="M14 4h6v6" />
      <path d="M20 4l-9 9" />
    </Icon>
  );
}

export function MoreIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </Icon>
  );
}
