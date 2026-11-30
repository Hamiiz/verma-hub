import { useEffect, useState, type ReactNode } from 'react';
import { Badge } from './Badge';
import { telegramAvatarUrl, telegramWebApp } from '../lib/telegram';

export interface AppShellProps {
  title: string;
  children: ReactNode;
  eyebrow?: string;
  subtitle?: string;
  actions?: ReactNode;
  onHome?: () => void;
  showBack?: boolean;
  scopeLabel?: string;
}

export function AppShell({
  title,
  children,
  eyebrow = 'Department hub',
  subtitle,
  actions,
  onHome,
  showBack = false,
  scopeLabel,
}: AppShellProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const avatarUrl = telegramAvatarUrl();
  const showAvatar = Boolean(avatarUrl && !avatarFailed);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  useEffect(() => {
    if (!showBack) return;
    const backButton = telegramWebApp()?.BackButton;
    if (!backButton) return;
    const handleBack = () => onHome?.();
    backButton.show();
    backButton.onClick(handleBack);
    return () => {
      backButton.offClick?.(handleBack);
      backButton.hide();
    };
  }, [showBack, onHome]);

  return (
    <div className="vh-shell">
      <header className="vh-header">
        <div className="vh-header__inner">
          <button
            aria-label="Go to Home"
            className="vh-brand"
            onClick={onHome}
            title="Go to Home"
            type="button"
            disabled={!onHome}
          >
            <span aria-hidden="true" className="vh-brand__mark">
              {showAvatar ? (
                <img
                  alt=""
                  className="vh-brand__avatar"
                  onError={() => setAvatarFailed(true)}
                  src={avatarUrl}
                />
              ) : (
                'V'
              )}
            </span>
            <span className="vh-brand__name">Verma Hub</span>
          </button>
          <div className="vh-header__actions">
            {scopeLabel ? <Badge accent>{scopeLabel}</Badge> : null}
            {actions}
          </div>
        </div>
      </header>
      <main className="vh-main">
        <div className="vh-page-head">
          <span className="vh-eyebrow">{eyebrow}</span>
          <h1 className="vh-page-title">{title}</h1>
          {subtitle ? <p className="vh-page-subtitle">{subtitle}</p> : null}
        </div>
        {children}
      </main>
    </div>
  );
}
