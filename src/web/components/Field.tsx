import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

export interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}

export function Field({ label, htmlFor, hint, error, children }: FieldProps) {
  const hintId = htmlFor ? `${htmlFor}-hint` : undefined;
  const errorId = htmlFor ? `${htmlFor}-error` : undefined;
  const describedBy = [error ? errorId : null, !error && hint ? hintId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="vh-field">
      <label className="vh-field__label" htmlFor={htmlFor}>
        {label}
      </label>
      <div className="vh-field__control-wrap" data-describedby={describedBy}>
        {children}
      </div>
      {error ? (
        <span className="vh-field__error" id={errorId} role="status">
          {error}
        </span>
      ) : null}
      {!error && hint ? (
        <span className="vh-field__hint" id={hintId}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement>;
export function Input({ className = '', ...rest }: InputProps) {
  return <input {...rest} className={['vh-field__control', className].filter(Boolean).join(' ')} />;
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;
export function Select({ className = '', children, ...rest }: SelectProps) {
  return (
    <select {...rest} className={['vh-field__control', className].filter(Boolean).join(' ')}>
      {children}
    </select>
  );
}

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;
export function Textarea({ className = '', ...rest }: TextareaProps) {
  return <textarea {...rest} className={['vh-field__control', className].filter(Boolean).join(' ')} />;
}
