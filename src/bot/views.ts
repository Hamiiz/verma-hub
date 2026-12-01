import { Markup } from 'telegraf';
import { env } from '../config/env';

export interface IncentiveRow {
  month: string;
  amount: number;
  currency: string;
}

export function renderCurrent(incentive: IncentiveRow | null, firstName: string): string {
  if (incentive) {
    return `Hi ${firstName}, Your Latest Incentive (${incentive.month}):\nAmount: ETB ${incentive.amount.toFixed(2)}`;
  }
  return 'No incentive data found in your records. Please contact administrator if you believe this is an error.';
}

export function renderHistory(history: IncentiveRow[]): string {
  if (history.length === 0) return 'No incentive history found for your account.';

  const max = Math.max(...history.map((r) => r.amount));
  const bars = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
  const bar = (amount: number) => (amount === 0 ? '▁' : bars[Math.min(7, Math.floor((amount / max) * 7))]);

  let trend = '';
  if (history.length >= 2) {
    const diff = history[0].amount - history[1].amount;
    trend = diff > 0 ? ' Trend: up.' : diff < 0 ? ' Trend: down.' : ' Trend: unchanged.';
  }

  let message = `Your Incentive History (Last 6 Months)${trend}\n\n`;
  history.forEach((record) => {
    message += `${bar(record.amount)} ${record.month}: ETB ${record.amount.toFixed(2)}\n`;
  });
  const total = history.reduce((sum, r) => sum + r.amount, 0);
  return `${message}\nTotal: ETB ${total.toFixed(2)}`;
}

export function renderNotLinked(kind: 'current' | 'history'): string {
  const purpose = kind === 'current' ? 'view your incentives' : 'view your incentive history';
  return (
    'Your account is not linked yet.\n\n' +
    `To ${purpose}, you need to link your Telegram account with your employee record.\n\n` +
    'Please use /link to connect your account.'
  );
}

export function renderLinkSuccess(fullName: string, nameId: string): string {
  return (
    'Successfully Linked!\n\n' +
    `${fullName}\n` +
    `${nameId}\n\n` +
    'You can now check your incentives:\n' +
    '/current - This month\'s incentive\n' +
    '/history - 6-month history'
  );
}

export function renderLinkGuide(): string {
  return (
    'Name ID format examples:\n\n' +
    '• 2-part name `John Smith` → `JOHNSSMITH`\n' +
    '• 3-part name `Abebe Kebede Tesfaye` → `ABEBEKTESFAYE`\n\n' +
    'Send the exact Name ID from your employee record.'
  );
}

export function renderLinkFailure(message: string, suggestions: Array<{ nameId: string; fullName: string }>): string {
  if (suggestions.length > 0) {
    let text = 'Linking Failed\n\nName ID not found. Did you mean:\n\n';
    suggestions.forEach((s, i) => {
      text += `  ${i + 1}. \`${s.nameId}\`  (${s.fullName})\n`;
    });
    return `${text}\nCopy one of the above and try /link again.`;
  }
  return `Linking Failed\n\nError: ${message}\n\nPlease:\n• Double-check your Name ID spelling\n• Contact admin if you need help\n• Try /link again`;
}

export function miniAppUrl(screen = 'home'): string {
  const base = (env.MINI_APP_URL || `${env.API_BASE_URL.replace(/\/$/, '')}/app`).replace(/\/$/, '');
  return `${base}?screen=${encodeURIComponent(screen)}`;
}

export function openAppButton(label: string, screen = 'home') {
  return Markup.button.webApp(label, miniAppUrl(screen));
}

export function renderHelp(isAdmin: boolean, firstName: string): string {
  const user = (
    'Welcome to Verma Hub, ' + (firstName || 'there') + '!\n\n' +
    'User Commands:\n' +
    '/profile - View your profile\n' +
    '/current - Check your latest incentive\n' +
    '/history - View 6-month history\n' +
    '/link - Link your account\n' +
    '/feedback - Send anonymous or named feedback\n' +
    '/myot - View your OT signups\n\n' +
    'Use the menu below to explore each department.'
  );
  if (!isAdmin) return user;
  return (
    `Welcome Admin ${firstName}!\n\n${user}\n\n` +
    'Admin Commands:\n' +
    '/upload - Upload incentive Excel file\n' +
    '/report - Generate reports\n' +
    '/unlink NAMEID - Unlink user account\n' +
    '/notifications - View notification history\n' +
    '/cleanup - Manage inactive users\n' +
    '/otcleanup [days] - Delete old closed OT events\n' +
    '/newot - Create an OT event\n' +
    '/editot - Edit an open OT event\n' +
    '/closesignup - Close OT signups and review the list\n' +
    '/status - View an OT signup roster\n' +
    '/summary - Totals by day and class\n' +
    '/export - Download an OT CSV\n' +
    '/remove - Remove an agent signup\n' +
    '/cancelot - Delete an open OT event\n' +
    '/addadmin - Add an OT admin\n' +
    '/removeadmin - Remove a bot-managed OT admin\n' +
    '/listadmins - List OT admins\n' +
    '/disableday - Close days for signups\n' +
    '/fbstats - Feedback statistics'
  );
}

type MenuButton =
  | ReturnType<typeof Markup.button.callback>
  | ReturnType<typeof Markup.button.webApp>;

export const mainKeyboard = (hiddenAppIds: readonly string[] = []) => {
  const visible = (id: string) => !hiddenAppIds.includes(id);
  const rows: MenuButton[][] = [[openAppButton('Open Verma Hub')]];
  const services = [];
  if (visible('incentives')) services.push(Markup.button.callback('Incentives', 'menu:incentives'));
  if (visible('overtime')) services.push(Markup.button.callback('Overtime', 'menu:ot'));
  if (services.length) rows.push(services);

  const support = [];
  if (visible('feedback')) support.push(Markup.button.callback('Feedback', 'menu:feedback'));
  if (visible('timeoff')) support.push(Markup.button.callback('Time off', 'menu:timeoff'));
  if (support.length) rows.push(support);

  rows.push([Markup.button.callback('Help', 'menu:help')]);
  return Markup.inlineKeyboard(rows);
};

export const feedbackKeyboard = (isAnonymous = false) =>
  Markup.inlineKeyboard([
    [
      Markup.button.callback('Send Feedback', 'fb:start'),
      Markup.button.callback(isAnonymous ? 'Turn Off Anonymous Mode' : 'Turn On Anonymous Mode', 'fb:myanon'),
    ],
    [Markup.button.callback('« Main menu', 'menu:main')],
  ]);

export const incentiveKeyboard = () =>
  Markup.inlineKeyboard([
    [Markup.button.callback('Current', 'inc:current'), Markup.button.callback('History', 'inc:history')],
    [Markup.button.callback('Link', 'inc:link'), Markup.button.callback('Profile', 'inc:profile')],
    [Markup.button.callback('« Main menu', 'menu:main')],
  ]);

export const adminKeyboard = () =>
  Markup.inlineKeyboard([
    [Markup.button.callback('Upload', 'inc:upload:help'), Markup.button.callback('Report', 'inc:report')],
    [Markup.button.callback('Notifications', 'inc:notifications'), Markup.button.callback('Cleanup', 'inc:cleanup:dry')],
    [Markup.button.callback('Duplicates', 'inc:duplicates'), Markup.button.callback('« Main menu', 'menu:main')],
  ]);
