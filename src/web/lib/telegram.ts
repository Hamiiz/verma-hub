import { COPY } from './copy';

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

export interface TelegramThemeParams {
  bg_color?: string;
  text_color?: string;
  hint_color?: string;
  link_color?: string;
  button_color?: string;
  button_text_color?: string;
  secondary_bg_color?: string;
}

export interface TelegramWebApp {
  initData: string;
  initDataUnsafe: { user?: TelegramUser };
  colorScheme: 'light' | 'dark';
  themeParams: TelegramThemeParams;
  ready: () => void;
  expand: () => void;
  close: () => void;
  enableClosingConfirmation?: () => void;
  disableClosingConfirmation?: () => void;
  onEvent: (event: string, handler: () => void) => void;
  offEvent?: (event: string, handler: () => void) => void;
  HapticFeedback?: {
    impactOccurred?: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
  };
  BackButton?: {
    isVisible: boolean;
    show: () => void;
    hide: () => void;
    onClick: (handler: () => void) => void;
    offClick?: (handler: () => void) => void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function telegramWebApp(): TelegramWebApp | undefined {
  return typeof window === 'undefined' ? undefined : window.Telegram?.WebApp;
}

export function telegramAvatarUrl(): string | undefined {
  const url = telegramWebApp()?.initDataUnsafe.user?.photo_url;
  return url?.startsWith('https://') ? url : undefined;
}

function setVar(name: string, value: string | undefined) {
  if (value) document.documentElement.style.setProperty(name, value);
}

export function applyTelegramTheme(webApp: TelegramWebApp): void {
  const theme = webApp.themeParams ?? {};
  document.documentElement.dataset.vhTheme = webApp.colorScheme;
  setVar('--tg-theme-bg-color', theme.bg_color);
  setVar('--tg-theme-text-color', theme.text_color);
  setVar('--tg-theme-hint-color', theme.hint_color);
  setVar('--tg-theme-link-color', theme.link_color);
  setVar('--tg-theme-button-color', theme.button_color);
  setVar('--tg-theme-button-text-color', theme.button_text_color);
  setVar('--tg-theme-secondary-bg-color', theme.secondary_bg_color ?? theme.bg_color);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.bg_color ?? '#000000');
}

export function setupTelegram(): TelegramWebApp | undefined {
  const webApp = telegramWebApp();
  if (!webApp) return undefined;
  webApp.ready();
  webApp.expand();
  applyTelegramTheme(webApp);
  webApp.onEvent('themeChanged', () => applyTelegramTheme(webApp));
  return webApp;
}

export function haptic(style: 'light' | 'success' | 'error' = 'light'): void {
  const feedback = telegramWebApp()?.HapticFeedback;
  if (style === 'light') feedback?.impactOccurred?.('light');
  else feedback?.notificationOccurred?.(style);
}

export function requireInitData(): string {
  const initData = telegramWebApp()?.initData;
  if (!initData) throw new Error(COPY.telegramRequired);
  return initData;
}
