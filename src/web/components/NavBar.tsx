import { AppIcon } from './AppIcon';
import { navItems, type AppScreen } from '../lib/navigation';

export interface NavBarProps {
  active: AppScreen;
  canAdmin: boolean;
  visibleAppIds: readonly string[];
  onNavigate: (screen: AppScreen) => void;
}

export function NavBar({ active, canAdmin, visibleAppIds, onNavigate }: NavBarProps) {
  const items = navItems(canAdmin, visibleAppIds);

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
            <AppIcon className="vh-nav__icon" id={item.id} />
            <span className="vh-nav__label">{item.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
