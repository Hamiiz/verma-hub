export type AppScreen = 'home' | 'feedback' | 'overtime' | 'incentives' | 'admin';

export interface NavItem {
  id: AppScreen;
  label: string;
}

const baseItems: NavItem[] = [
  { id: 'home', label: 'Home' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'overtime', label: 'Overtime' },
  { id: 'incentives', label: 'Incentives' },
];

export function navItems(canAdmin: boolean): NavItem[] {
  return canAdmin ? [...baseItems, { id: 'admin', label: 'Admin' }] : baseItems;
}

export function isAppScreen(value: string): value is AppScreen {
  return ['home', 'feedback', 'overtime', 'incentives', 'admin'].includes(value);
}
