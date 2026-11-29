import type { ReactNode } from 'react';
import { isAppScreen, navItems, type AppScreen } from '../lib/navigation';

export interface NavBarProps {
  active: AppScreen;
  canAdmin: boolean;
  onNavigate: (screen: AppScreen) => void;
}

const icons: Record<AppScreen, ReactNode> = {
  home: <path d="M4 10.5 12 4l8 6.5V20h-6v-5h-4v5H4z" />,
  feedback: <path d="M5 5h14v11H9l-4 3z" />,
  overtime: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l3 2" />
    </>
  ),
  incentives: (
    <>
      <path d="M5 19V11M12 19V5M19 19v-6" />
      <path d="M3 19h18" />
    </>
  ),
  admin: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1M7.7 16.3l-2.1 2.1" />
    </>
  ),
};

export function NavBar({ active, canAdmin, onNavigate }: NavBarProps) {
  const items = navItems(canAdmin).filter((item) => isAppScreen(item.id));

  return (
    <nav aria-label="Main navigation" className="vh-nav">
      <div className="vh-nav__inner">
        {items.map((item) => (
          <button
            aria-current={item.id === active ? 'page' : undefined}
            className={item.id === active ? 'vh-nav__item vh-nav__item--active' : 'vh-nav__item'}
            key={item.id}
            onClick={() => onNavigate(item.id)}
            type="button"
          >
            <svg
              aria-hidden="true"
              className="vh-nav__icon"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
              viewBox="0 0 24 24"
            >
              {icons[item.id]}
            </svg>
            <span className="vh-nav__label">{item.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
