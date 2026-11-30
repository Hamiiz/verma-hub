import { useEffect, useState } from 'react';
import { AppIcon } from './AppIcon';
import { navItems, overflowNavItems, primaryNavItems, type AppScreen } from '../lib/navigation';

export interface NavBarProps {
  active: AppScreen;
  canAdmin: boolean;
  visibleAppIds: readonly string[];
  onNavigate: (screen: AppScreen) => void;
}

export function NavBar({ active, canAdmin, visibleAppIds, onNavigate }: NavBarProps) {
  const items = navItems(canAdmin, visibleAppIds);
  const primary = primaryNavItems(canAdmin, visibleAppIds);
  const overflow = overflowNavItems(canAdmin, visibleAppIds);
  const [open, setOpen] = useState(false);
  const overflowActive = overflow.some((item) => item.id === active);

  useEffect(() => {
    setOpen(false);
  }, [active, canAdmin, visibleAppIds.join('|')]);

  return (
    <nav aria-label="Main navigation" className="vh-nav">
      <div className="vh-nav__inner">
        {(overflow.length ? primary : items).map((item) => (
          <button
            aria-current={item.id === active ? 'page' : undefined}
            className={item.id === active ? 'vh-nav__item vh-nav__item--active' : 'vh-nav__item'}
            key={item.id}
            onClick={() => onNavigate(item.id)}
            type="button"
          >
            <AppIcon className="vh-nav__icon" id={item.id} />
            <span className="vh-nav__label">{item.label}</span>
          </button>
        ))}
        {overflow.length ? (
          <div className="vh-nav__more">
            <button
              aria-current={overflowActive ? 'page' : undefined}
              aria-expanded={open}
              aria-haspopup="menu"
              className={
                overflowActive || open ? 'vh-nav__item vh-nav__item--active' : 'vh-nav__item'
              }
              onClick={() => setOpen((value) => !value)}
              type="button"
            >
              <AppIcon className="vh-nav__icon" id={overflowActive ? active : 'admin'} />
              <span className="vh-nav__label">More</span>
            </button>
            {open ? (
              <div className="vh-nav__menu" role="menu">
                {overflow.map((item) => (
                  <button
                    aria-current={item.id === active ? 'page' : undefined}
                    className={
                      item.id === active ? 'vh-nav__menu-item vh-nav__menu-item--active' : 'vh-nav__menu-item'
                    }
                    key={item.id}
                    onClick={() => onNavigate(item.id)}
                    role="menuitem"
                    type="button"
                  >
                    <AppIcon className="vh-nav__icon" id={item.id} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </nav>
  );
}
