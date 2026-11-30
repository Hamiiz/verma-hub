import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string) =>
  readFileSync(path.resolve(process.cwd(), relative), 'utf8');

const css = read('src/web/styles/components.css');
const layoutCss = read('src/web/styles/layout.css');
const appShell = read('src/web/components/AppShell.tsx');
const tabs = read('src/web/components/Tabs.tsx');
const dataTable = read('src/web/components/DataTable.tsx');
const adminConsole = read('src/web/screens/AdminConsole.tsx');
const appsAdmin = read('src/web/screens/admin/AppsAdmin.tsx');
const incentives = read('src/web/screens/member/IncentivesScreen.tsx');
const feedback = read('src/web/screens/member/FeedbackScreen.tsx');
const overtime = read('src/web/screens/member/OvertimeScreen.tsx');

describe('Mini App mobile UX', () => {
  it('uses pressed controls instead of incomplete tab semantics', () => {
    expect(tabs).toContain('aria-pressed={item.id === value}');
    expect(tabs).not.toContain('aria-selected');
    expect(css).toContain(".vh-tab[aria-pressed='true']");
  });

  it('turns wide tables into labelled cards on small screens', () => {
    expect(dataTable).toContain('data-label={column.header}');
    expect(css).toContain('@media (max-width: 640px)');
    expect(css).toContain('content: attr(data-label)');
  });

  it('keeps status messages above the fixed bottom navigation', () => {
    expect(css).toContain('bottom: calc(96px');
    expect(css).toContain('.vh-nav__item--active');
    expect(css).toContain('border-top-color: var(--vh-accent)');
  });

  it('avoids all-caps primary controls', () => {
    expect(css).not.toMatch(/\.vh-button\s*\{[^}]*text-transform:\s*uppercase/s);
    expect(css).not.toMatch(/\.vh-nav__label\s*\{[^}]*text-transform:\s*uppercase/s);
  });

  it('gives every member screen loading and retry states', () => {
    for (const source of [incentives, feedback, overtime]) {
      expect(source).toContain('<LoadingState />');
      expect(source).toContain('<ErrorState');
      expect(source).toContain('onRetry={() => void load()}');
    }
  });

  it('keeps headers clear of duplicate home actions', () => {
    for (const source of [incentives, feedback, overtime, adminConsole, appsAdmin]) {
      expect(source).not.toContain('actions={<Button');
    }
  });

  it('requires an explicit match before linking', () => {
    expect(incentives).toContain('setSelectedNameId');
    expect(incentives).toContain('disabled={!selectedNameId || selectedNameId === profile?.nameId}');
    expect(incentives).toContain('setConfirmChange(true)');
    expect(incentives).toContain('Select a match before ');
    expect(incentives).toContain('changing your Name ID');
  });

  it('uses a one-tap visibility choice and guards restricted accounts', () => {
    expect(feedback).toContain('aria-label="Visibility"');
    expect(feedback).toContain('aria-pressed={anonymous}');
    expect(feedback).toContain('disabled={!content.trim() || restricted}');
  });

  it('shows skeletons while switching overtime events', () => {
    expect(overtime).toContain('setDetailLoading(true)');
    expect(overtime).toContain('<Skeleton />');
  });

  it('uses compact mobile service rows on Home', () => {
    expect(layoutCss).toContain('.vh-module-list');
    expect(layoutCss).toContain('.vh-module-row');
    expect(layoutCss).toContain('.vh-module-row__description');
  });

  it('uses the Telegram profile photo with a safe fallback', () => {
    expect(appShell).toContain('telegramAvatarUrl');
    expect(appShell).toContain('avatarFailed');
    expect(appShell).toContain("'V'");
  });
});
