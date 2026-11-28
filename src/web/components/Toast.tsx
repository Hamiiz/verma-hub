export interface ToastProps {
  message?: string;
  tone?: 'status' | 'error';
}

export function Toast({ message, tone = 'status' }: ToastProps) {
  if (!message) return null;
  return (
    <div className={tone === 'error' ? 'vh-toast vh-toast--error' : 'vh-toast'} role={tone === 'error' ? 'alert' : 'status'}>
      {message}
    </div>
  );
}
