import { Markup } from 'telegraf';
import { env } from '../config/env';

export interface IncentiveRow {
  month: string;
  amount: number;
  currency: string;
}

export function renderStart(isAdmin: boolean, firstName: string): string {
  if (!isAdmin) {
    return (
      `👋 Welcome ${firstName || 'there'}!\n\n` +
      'I can help you check your incentives.\n' +
      'Use the buttons below or type commands directly.\n\n' +
      '💡 Tip: Use /profile to see your account details.'
    );
  }
  return (
    `👑 Welcome Admin ${firstName || 'there'}!\n\n` +
    '📊 User Commands:\n' +
    '/profile - View your profile\n' +
    '/current - Check your latest incentive\n' +
    '/history - View 6-month history\n' +
    '/link - Link your account\n\n' +
    '👑 Admin Commands:\n' +
    '/upload - Upload incentive Excel file\n' +
    '/report - Generate reports\n' +
    '/unlink NAMEID - Unlink user account\n' +
    '/notifications - View notification history\n' +
    '/admin list - List all admins\n' +
    '/admin add ID - Add new admin\n' +
    '/admin remove ID - Remove admin\n' +
    '/cleanup - Manage inactive users'
  );
}

export const startKeyboard = (isAdmin: boolean) =>
  isAdmin
    ? Markup.inlineKeyboard([
        [
          Markup.button.callback('📤 Upload File', 'cmd_upload'),
          Markup.button.callback('📊 Report', 'cmd_report'),
        ],
        [
          Markup.button.callback('🔔 Notifications', 'cmd_notifications'),
          Markup.button.callback('🗑️ Cleanup', 'cmd_cleanup'),
        ],
      ])
    : Markup.inlineKeyboard([
        [Markup.button.callback('💰 Check Latest Incentive', 'cmd_current')],
        [
          Markup.button.callback('📊 View History', 'cmd_history'),
          Markup.button.callback('🔗 Link Account', 'cmd_link'),
        ],
      ]);

export function renderCurrent(incentive: IncentiveRow | null, firstName: string): string {
  if (incentive) {
    return `💰 Hi ${firstName}, Your Latest Incentive (${incentive.month}):\nAmount: ETB ${incentive.amount.toFixed(2)}`;
  }
  return 'No incentive data found in your records. Please contact administrator if you believe this is an error.';
}

export function renderHistory(history: IncentiveRow[]): string {
  if (history.length === 0) return 'No incentive history found for your account.';

  const max = Math.max(...history.map((r) => r.amount));
  const bars = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
  const bar = (amount: number) =>
    amount === 0 ? '▁' : bars[Math.min(7, Math.floor((amount / max) * 7))];

  let trend = '';
  if (history.length >= 2) {
    const diff = history[0].amount - history[1].amount;
    trend = diff > 0 ? ' 📈' : diff < 0 ? ' 📉' : ' ➡️';
  }

  let message = `📊 Your Incentive History (Last 6 Months):${trend}\n\n`;
  history.forEach((record) => {
    message += `${bar(record.amount)} ${record.month}: ETB ${record.amount.toFixed(2)}\n`;
  });
  const total = history.reduce((sum, r) => sum + r.amount, 0);
  return `${message}\n💰 Total: ETB ${total.toFixed(2)}`;
}

export function renderNotLinked(kind: 'current' | 'history'): string {
  const purpose = kind === 'current' ? 'view your incentives' : 'view your incentive history';
  return (
    '🔗 Your account is not linked yet!\n\n' +
    `To ${purpose}, you need to link your Telegram account with your employee record.\n\n` +
    'Please use /link to connect your account.'
  );
}

export function renderLinkSuccess(fullName: string, nameId: string): string {
  return (
    '✅ Successfully Linked!\n\n' +
    `👤 ${fullName}\n` +
    `🆔 ${nameId}\n\n` +
    'You can now check your incentives:\n' +
    "💰 /current - This month's incentive\n" +
    '📊 /history - 6-month history'
  );
}

export function renderAlreadyLinked(fullName: string, nameId: string): string {
  return (
    '✅ Your account is already linked!\n\n' +
    `Name: ${fullName}\n` +
    `Name ID: ${nameId}\n\n` +
    'You can use:\n' +
    '/current - Check current incentive\n' +
    '/history - View 6-month history'
  );
}

export function renderLinkGuide(): string {
  return (
    '📖 Name ID Format Guide\n\n' +
    'Standard (most people):\n' +
    'Format: FirstName + FatherInitial + FatherName\n' +
    '• Abebe Debebe → AbebeDDebebe\n' +
    '• Helen Teshome → HelenTTeshome\n\n' +
    'If you share a FULLNAME with someone else use this one instead:\n' +
    'Format: FirstName + FatherInitial + GrandFatherName\n' +
    '• Ahmed Shemsu Ali → AhmedSAli\n' +
    '• Helen Teshome Demeke → HelenTDemeke\n\n' +
    'OR, use FirstName + GrandFatherInitial + GrandFatherName\n' +
    '• Ahmed Shemsu Ali → AhmedAAli\n' +
    '• Helen Teshome Demeke → HelenDDemeke\n\n' +
    'Now type your Name ID:'
  );
}

export function renderLinkFailure(
  message: string,
  suggestions: Array<{ nameId: string; fullName: string }>,
): string {
  if (suggestions.length > 0) {
    let text = '❌ Linking Failed\n\n❓ Name ID not found. Did you mean:\n\n';
    suggestions.forEach((s, i) => {
      text += `  ${i + 1}. \`${s.nameId}\`  (${s.fullName})\n`;
    });
    return `${text}\n💡 Copy one of the above and try /link again.`;
  }
  return (
    '❌ Linking Failed\n\n' +
    `Error: ${message}\n\n` +
    'Please:\n' +
    '• Double-check your Name ID spelling\n' +
    '• Contact admin if you need help @hamiiz_mh \n' +
    '• Try /link again'
  );
}

export function miniAppUrl(screen = 'home'): string {
  const base = (env.MINI_APP_URL || `${env.API_BASE_URL.replace(/\/$/, '')}/app`).replace(/\/$/, '');
  return `${base}?screen=${encodeURIComponent(screen)}`;
}

export function openAppButton(label: string, screen = 'home') {
  return Markup.button.webApp(label, miniAppUrl(screen));
}

export function renderHelp(isAdmin: boolean, firstName: string): string {
  const user =
    '📊 User Commands:\n' +
    '/current - Check your latest incentive\n' +
    '/history - View 6-month history\n' +
    '/profile - View your profile\n' +
    '/link - Link your account';
  if (!isAdmin) {
    return `${firstName ? `Hi ${firstName}!\n\n` : ''}${user}`;
  }
  return (
    `${firstName ? `Hi ${firstName}!\n\n` : ''}${user}\n\n` +
    '👑 Admin Commands:\n' +
    '/upload - Upload incentive Excel file\n' +
    '/report - Generate reports\n' +
    '/recent - Recent incentive updates\n' +
    '/unlink NAMEID - Unlink user account\n' +
    '/notifications - View notification history\n' +
    '/duplicates - Find and merge duplicate users\n' +
    '/cleanup preview - See who would be archived\n' +
    '/cleanup run - Archive inactive users\n' +
    '/webhook_info - Webhook diagnostics\n' +
    '/admin list - List all admins\n' +
    '/admin add ID - Add new admin\n' +
    '/admin remove ID - Remove admin'
  );
}

export const helpKeyboard = (isAdmin: boolean) =>
  isAdmin
    ? adminKeyboard()
    : Markup.inlineKeyboard([
        [Markup.button.callback('💰 Latest Incentive', 'cmd_current')],
        [Markup.button.callback('📊 View History', 'cmd_history')],
      ]);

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
    [Markup.button.callback('💰 Latest Incentive', 'cmd_current')],
    [
      Markup.button.callback('📊 View History', 'cmd_history'),
      Markup.button.callback('🔗 Link Account', 'cmd_link'),
    ],
    [Markup.button.callback('« Main menu', 'menu:main')],
  ]);

export const adminKeyboard = () =>
  Markup.inlineKeyboard([
    [Markup.button.callback('📤 Upload File', 'cmd_upload'), Markup.button.callback('📊 Report', 'cmd_report')],
    [
      Markup.button.callback('🔔 Notifications', 'cmd_notifications'),
      Markup.button.callback('🗑️ Cleanup', 'cmd_cleanup'),
    ],
    [Markup.button.callback('« Main menu', 'menu:main')],
  ]);

export const reportKeyboard = () =>
  Markup.inlineKeyboard([
    [
      Markup.button.callback('📅 Monthly Report', 'report_monthly'),
      Markup.button.callback('💰 Total Incentives', 'report_total'),
    ],
    [
      Markup.button.callback('🔗 User Linking Status', 'report_linking'),
      Markup.button.callback('🏆 Top Earners', 'report_top_earners'),
    ],
    [
      Markup.button.callback('😴 Inactive Users', 'report_inactive'),
      Markup.button.callback('⏱️ Recent Updates', 'report_recent'),
    ],
  ]);

export const duplicatesKeyboard = (index: number, duplicate: { employee1: { id: number }; employee2: { id: number } }) =>
  Markup.inlineKeyboard([
    [
      Markup.button.callback(
        'Merge 2 into 1',
        `merge_dup:${duplicate.employee1.id}:${duplicate.employee2.id}:${index}`,
      ),
    ],
    [
      Markup.button.callback(
        'Merge 1 into 2',
        `merge_dup:${duplicate.employee2.id}:${duplicate.employee1.id}:${index}`,
      ),
    ],
    [Markup.button.callback('Skip', `skip_dup:${index + 1}`)],
  ]);

export function renderDuplicatePrompt(
  duplicate: {
    employee1: { fullName: string; nameId: string; isLinked?: boolean };
    employee2: { fullName: string; nameId: string; isLinked?: boolean };
    similarity: number;
  },
  index: number,
  total: number,
): string {
  return (
    `⚠️ *Potential Duplicate found!* (${duplicate.similarity}% match)\n\n` +
    `*Record 1:*\nName: ${duplicate.employee1.fullName}\nID: ${duplicate.employee1.nameId}\nLinked: ${
      duplicate.employee1.isLinked ? 'Yes' : 'No'
    }\n\n` +
    `*Record 2:*\nName: ${duplicate.employee2.fullName}\nID: ${duplicate.employee2.nameId}\nLinked: ${
      duplicate.employee2.isLinked ? 'Yes' : 'No'
    }\n\n` +
    `_Pair ${index + 1} of ${total}_`
  );
}

export const cleanupHelp =
  '🗑️ Storage Cleanup\n\n' +
  'Deletes incentive history and archives users who received no incentives in the last 2 months.\n\n' +
  '/cleanup preview — See who would be archived\n' +
  '/cleanup run     — Archive inactive users (sends a notification first)';
