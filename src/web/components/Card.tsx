import type { ButtonHTMLAttributes, HTMLAttributes } from 'react';

interface CardBaseProps {
  compact?: boolean;
}

export interface CardProps extends CardBaseProps, HTMLAttributes<HTMLDivElement> {}

export function Card({ compact = false, className = '', children, ...rest }: CardProps) {
  const classes = ['vh-card', compact ? 'vh-card--compact' : '', className].filter(Boolean).join(' ');
  return (
    <div {...rest} className={classes}>
      {children}
    </div>
  );
}

export interface CardButtonProps extends CardBaseProps, ButtonHTMLAttributes<HTMLButtonElement> {}

export function CardButton({ compact = false, className = '', children, type = 'button', ...rest }: CardButtonProps) {
  const classes = [
    'vh-card',
    'vh-card--interactive',
    compact ? 'vh-card--compact' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button {...rest} className={classes} type={type}>
      {children}
    </button>
  );
}
