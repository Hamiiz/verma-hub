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
  return (
    <div className="vh-field">
      <label className="vh-field__label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? <span className="vh-field__error">{error}</span> : null}
      {!error && hint ? <span className="vh-field__hint">{hint}</span> : null}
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
