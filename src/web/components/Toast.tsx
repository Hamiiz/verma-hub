import { useEffect, useState } from 'react';

export interface ToastProps {
  message?: string;
  tone?: 'status' | 'error';
}

const DISMISS_MS = { status: 5_000, error: 8_000 } as const;

export function Toast({ message, tone = 'status' }: ToastProps) {
  const [visible, setVisible] = useState(Boolean(message));

  useEffect(() => {
    setVisible(Boolean(message));
    if (!message) return;
    const timer = window.setTimeout(() => setVisible(false), DISMISS_MS[tone]);
    return () => window.clearTimeout(timer);
  }, [message, tone]);

  if (!message || !visible) return null;
  return (
    <div
      className={tone === 'error' ? 'vh-toast vh-toast--error' : 'vh-toast'}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      {message}
    </div>
  );
}
