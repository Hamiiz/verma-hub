import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAppScreen, navItems } from '../src/web/lib/navigation';

const read = (relative: string) =>
  readFileSync(path.resolve(process.cwd(), relative), 'utf8');

const app = read('src/web/App.tsx');
const home = read('src/web/screens/HomeScreen.tsx');
const incentives = read('src/web/screens/member/IncentivesScreen.tsx');
const feedback = read('src/web/screens/member/FeedbackScreen.tsx');
const overtime = read('src/web/screens/member/OvertimeScreen.tsx');
const timeoff = read('src/web/screens/member/TimeOffScreen.tsx');
const apiClient = read('src/web/lib/api.ts');
const appVisibility = read('src/web/hooks/useAppVisibility.ts');
const authRoute = read('src/api/routes/auth.ts');
const adminConsole = read('src/web/screens/AdminConsole.tsx');
const adminSources = [
  'src/web/screens/admin/FeedbackAdmin.tsx',
  'src/web/screens/admin/OvertimeAdmin.tsx',
  'src/web/screens/admin/IncentiveAdmin.tsx',
  'src/web/screens/admin/AppsAdmin.tsx',
  'src/web/screens/admin/RolesAdmin.tsx',
]
  .map(read)
  .join('\n');

describe('Mini App member navigation', () => {
  it('routes every module from the app shell', () => {
    expect(app).toContain('NavBar');
    for (const screen of ['feedback', 'overtime', 'incentives', 'timeoff', 'admin']) {
      expect(app).toContain(`active === '${screen}'`);
    }
    expect(app).toContain("active === 'admin' && canAdmin");
  });

  it('shows the admin tab only with an admin scope', () => {
    expect(navItems(false).map((item) => item.id)).toEqual([
      'home',
      'feedback',
      'overtime',
      'incentives',
      'timeoff',
    ]);
    expect(navItems(true).map((item) => item.id)).toEqual([
      'home',
      'feedback',
      'overtime',
      'incentives',
      'timeoff',
      'admin',
    ]);
    expect(navItems(false, ['feedback']).map((item) => item.id)).toEqual(['home', 'feedback']);
    expect(isAppScreen('incentives')).toBe(true);
    expect(isAppScreen('timeoff')).toBe(true);
    expect(isAppScreen('unknown')).toBe(false);
  });

  it('makes home cards open real screens', () => {
    expect(home).toContain('onClick={() => navigate(module.id)}');
    expect(home).toContain("onClick={() => navigate('admin')}");
  });

  it('renders Time Off as a real screen instead of a dead toggle', () => {
    expect(app).toContain("active === 'timeoff'");
    expect(timeoff).toContain('Time Off workspace');
    expect(timeoff).toContain('Request submission is not');
    expect(timeoff).toContain('enabled yet because no approval workflow is connected.');
  });

  it('removes hidden apps from navigation and direct screens', () => {
    expect(app).toContain('useAppVisibility');
    expect(app).toContain('visibleAppIds');
    expect(app).toContain('hiddenRequested');
    expect(home).toContain('visibleAppIds.includes(app.id)');
  });
});

describe('Mini App member API wiring', () => {
  it('loads visible apps before rendering member screens', () => {
    expect(appVisibility).toContain('/api/apps');
    expect(app).toContain('useAppVisibility');
  });

  it('calls the member incentive endpoints', () => {
    expect(incentives).toContain('/api/incentives/me');
    expect(incentives).toContain('/api/incentives/current');
    expect(incentives).toContain('/api/incentives/history?months=12');
    expect(incentives).toContain('/api/incentives/link');
    expect(incentives).toContain('/api/incentives/me/unlink');
    expect(incentives).toContain('/api/incentives/me/alias');
  });

  it('calls the member feedback endpoints', () => {
    expect(feedback).toContain('/api/feedback/profile');
    expect(feedback).toContain('/api/feedback/categories');
    expect(feedback).toContain('/api/feedback/submit');
    expect(feedback).toContain('/api/feedback/identity');
    expect(feedback).toContain('/api/feedback/anonymous-default');
  });

  it('calls the member overtime endpoints', () => {
    expect(overtime).toContain('/api/overtime/events');
    expect(overtime).toContain('/api/overtime/events/${selectedId}');
    expect(overtime).toContain('/api/overtime/days-blocked?eventId=');
    expect(overtime).toContain('/api/overtime/signup');
    expect(overtime).toContain('/api/overtime/my');
    expect(overtime).toContain('/api/overtime/agent');
    expect(overtime).toContain('/api/overtime/agents');
  });

  it('reads the server error envelope and carries mini app identity into tokens', () => {
    expect(apiClient).toContain('body.error ?? body.code');
    expect(authRoute).toContain('username: user.username');
    expect(authRoute).toContain('firstName: user.firstName');
    expect(authRoute).toContain('lastName: user.lastName ?? undefined');
  });
});

describe('Admin console completeness', () => {
  it('mounts every scoped admin section', () => {
    for (const screen of ['FeedbackAdmin', 'OvertimeAdmin', 'IncentiveAdmin', 'AppsAdmin', 'RolesAdmin']) {
      expect(adminConsole).toContain(`<${screen}`);
    }
    expect(adminConsole).toContain('canManage(session, item.scope)');
  });

  it('covers the registered admin endpoints', () => {
    const endpoints = [
      '/api/admin/roles',
      '/api/admin/scopes',
      '/api/admin/apps',
      '/api/admin/apps/${encodeURIComponent(app.id)}',
      '/api/feedback/stats',
      '/api/feedback/reply-routes',
      '/api/feedback/reply',
      '/api/feedback/categories/create',
      '/api/feedback/categories/remove',
      '/api/feedback/ban',
      '/api/feedback/unban',
      '/api/incentives/employees',
      '/api/incentives/duplicates',
      '/api/incentives/latest-month',
      '/api/incentives/upload/preview',
      '/api/incentives/import',
      '/api/incentives/employee',
      '/api/incentives/parse-name',
      '/api/incentives/incentive',
      '/api/incentives/unlink',
      '/api/incentives/alias',
      '/api/incentives/merge',
      '/api/incentives/broadcast',
      '/api/incentives/cleanup',
      '/api/incentives/reports/monthly',
      '/api/incentives/reports/total',
      '/api/incentives/reports/top',
      '/api/incentives/reports/inactive',
      '/api/incentives/reports/recent',
      '/api/incentives/reports/linking',
      '/api/incentives/reports/notifications',
      '/api/overtime/admins',
      '/api/overtime/is-admin',
      '/api/overtime/events/${selectedId}/status',
      '/api/overtime/events/${selectedId}/summary',
      '/api/overtime/events/${selectedId}/signups',
      '/api/overtime/events/${selectedId}/publish',
      '/api/overtime/events/${selectedId}/close',
      '/api/overtime/events/${selectedId}/approve',
      '/api/overtime/events/${selectedId}/disabled-days',
      '/api/overtime/events/${selectedId}/cancel',
      '/api/overtime/events/${selectedId}/export',
      '/api/overtime/signups/${row.id}/remove',
      '/api/overtime/cleanup',
    ];
    const missing = endpoints.filter((endpoint) => !adminSources.includes(endpoint));
    expect(missing).toEqual([]);
  });
});
