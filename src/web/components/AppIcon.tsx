import type { ReactNode } from 'react';
import type { AppId } from '../../domain/apps';

type IconId = AppId | 'home' | 'admin';

const paths: Record<IconId, ReactNode> = {
  home: <path d="M4 10.5 12 4l8 6.5V20h-6v-5h-4v5H4z" />,
  feedback: <path d="M5 5h14v11H9l-4 3z" />,
  incentives: (
    <>
      <path d="M5 19V11M12 19V5M19 19v-6" />
      <path d="M3 19h18" />
    </>
  ),
  timeoff: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M4 10h16" />
    </>
  ),
  overtime: (
    <>
      <path d="M12 3v18M4.5 7.5 19.5 16.5M4.5 16.5 19.5 7.5" />
      <circle cx="12" cy="12" r="8" />
    </>
  ),
  admin: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1M7.7 16.3l-2.1 2.1" />
    </>
  ),
};

export function AppIcon({ id, className }: { id: IconId; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      {paths[id]}
    </svg>
  );
}
