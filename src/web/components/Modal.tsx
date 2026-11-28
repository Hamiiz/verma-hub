import { useEffect, useRef, type ReactNode } from 'react';

export interface ModalProps {
  open: boolean;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
}

export function Modal({ open, title, children, actions, onClose }: ModalProps) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="vh-modal" onMouseDown={onClose}>
      <div
        aria-label={title}
        aria-modal="true"
        className="vh-modal__panel"
        onClick={(event) => event.stopPropagation()}
        ref={panel}
        role="dialog"
        tabIndex={-1}
      >
        <div className="vh-state__title">{title}</div>
        {children}
        {actions ? <div className="vh-modal__actions">{actions}</div> : null}
      </div>
    </div>
  );
}
