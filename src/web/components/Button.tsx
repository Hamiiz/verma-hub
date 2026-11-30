import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  fullWidth?: boolean;
  loading?: boolean;
  children: ReactNode;
}

export function Button({
  variant = 'secondary',
  fullWidth = false,
  loading = false,
  className = '',
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  const classes = [
    'vh-button',
    `vh-button--${variant}`,
    fullWidth ? 'vh-button--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const { 'aria-label': ariaLabel, ...buttonRest } = rest;
  return (
    <button
      {...buttonRest}
      aria-busy={loading || undefined}
      aria-label={ariaLabel}
      className={classes}
      disabled={disabled || loading}
      type={type}
    >
      {loading ? 'Working' : children}
    </button>
  );
}
