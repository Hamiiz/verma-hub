import { APP_CATALOG, ROUTABLE_APP_IDS, type RoutableAppId } from '../../domain/apps';

export type AppScreen = 'home' | RoutableAppId | 'admin';

export interface NavItem {
  id: AppScreen;
  label: string;
}

const baseItems: NavItem[] = [
  { id: 'home', label: 'Home' },
  ...APP_CATALOG.filter(
    (app) => app.available && ROUTABLE_APP_IDS.includes(app.id as RoutableAppId),
  ).map((app) => ({ id: app.id as RoutableAppId, label: app.navLabel })),
];

export function navItems(
  canAdmin: boolean,
  visibleAppIds: readonly string[] = ROUTABLE_APP_IDS,
): NavItem[] {
  const visible = baseItems.filter(
    (item) => item.id === 'home' || visibleAppIds.includes(item.id),
  );
  return canAdmin ? [...visible, { id: 'admin', label: 'Admin' }] : visible;
}

export function isAppScreen(value: string): value is AppScreen {
  return value === 'home' || value === 'admin' || ROUTABLE_APP_IDS.includes(value as RoutableAppId);
}
