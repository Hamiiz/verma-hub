export type AppId = 'feedback' | 'overtime' | 'incentives' | 'timeoff';
export type RoutableAppId = Exclude<AppId, 'timeoff'>;

export interface AppDefinition {
  id: AppId;
  navLabel: string;
  title: string;
  label: string;
  body: string;
  available: boolean;
  defaultHidden: boolean;
}

export interface AppView extends AppDefinition {
  isHidden: boolean;
}

export const APP_CATALOG: readonly AppDefinition[] = [
  {
    id: 'feedback',
    navLabel: 'Feedback',
    title: 'Feedback',
    label: 'Anonymous reports',
    body: 'Submit a report, choose an alias and follow replies without exposing your identity.',
    available: true,
    defaultHidden: false,
  },
  {
    id: 'overtime',
    navLabel: 'Overtime',
    title: 'Overtime',
    label: 'Event signups',
    body: 'Browse open events, review your signups and check your agent status.',
    available: true,
    defaultHidden: false,
  },
  {
    id: 'incentives',
    navLabel: 'Incentives',
    title: 'Incentives',
    label: 'Monthly record',
    body: 'Link one nameId to Telegram and review the monthly incentive record.',
    available: true,
    defaultHidden: false,
  },
  {
    id: 'timeoff',
    navLabel: 'Time Off',
    title: 'Time Off',
    label: 'Availability requests',
    body: 'Time off requests will appear here when the service is released.',
    available: false,
    defaultHidden: true,
  },
];

export const APP_IDS: readonly AppId[] = APP_CATALOG.map((app) => app.id);
export const ROUTABLE_APP_IDS: readonly RoutableAppId[] = ['feedback', 'overtime', 'incentives'];

export function isAppId(value: string): value is AppId {
  return APP_IDS.includes(value as AppId);
}

export function isRoutableAppId(value: string): value is RoutableAppId {
  return ROUTABLE_APP_IDS.includes(value as RoutableAppId);
}
