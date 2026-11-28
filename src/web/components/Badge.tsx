import type { ReactNode } from 'react';

export function Badge({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return <span className={accent ? 'vh-badge vh-badge--accent' : 'vh-badge'}>{children}</span>;
}
