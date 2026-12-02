import { describe, expect, it } from 'vitest';
import {
  APP_CATALOG,
  APP_IDS,
  ROUTABLE_APP_IDS,
  isAppId,
  isRoutableAppId,
} from '../src/domain/apps';
import { isAppScreen, navItems } from '../src/web/lib/navigation';

describe('app registry', () => {
  it('keeps one canonical id for every app', () => {
    expect(new Set(APP_IDS).size).toBe(APP_IDS.length);
    expect(APP_IDS).toEqual(['feedback', 'incentives', 'timeoff', 'overtime']);
    expect(ROUTABLE_APP_IDS).toEqual(['feedback', 'incentives', 'timeoff', 'overtime']);
  });

  it('registers overtime as a visible, routable app', () => {
    const overtime = APP_CATALOG.find((app) => app.id === 'overtime');
    expect(overtime).toMatchObject({ available: true, defaultHidden: false, navLabel: 'Overtime' });
    expect(isAppId('overtime')).toBe(true);
    expect(isRoutableAppId('overtime')).toBe(true);
    expect(isAppScreen('overtime')).toBe(true);
  });

  it('marks timeoff as visible and routable', () => {
    const timeoff = APP_CATALOG.find((app) => app.id === 'timeoff');
    expect(timeoff).toMatchObject({
      available: true,
      defaultHidden: false,
      navLabel: 'Time Off',
    });
    expect(isAppId('timeoff')).toBe(true);
    expect(isRoutableAppId('timeoff')).toBe(true);
    expect(isAppScreen('timeoff')).toBe(true);
  });

  it('drives navigation from the shared registry', () => {
    expect(navItems(false).map((item) => item.id)).toEqual([
      'home',
      'feedback',
      'incentives',
      'timeoff',
      'overtime',
    ]);
    expect(navItems(false, ['feedback']).map((item) => item.id)).toEqual(['home', 'feedback']);
    expect(navItems(true, ['feedback']).map((item) => item.id)).toEqual([
      'home',
      'feedback',
      'admin',
    ]);
  });
});
