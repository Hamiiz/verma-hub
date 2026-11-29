import type { ReactNode } from 'react';
import { COPY } from '../lib/copy';
import { Button } from './Button';

export interface EmptyStateProps {
  title: string;
  body?: string;
  action?: ReactNode;
}

export function EmptyState({ title, body, action }: EmptyStateProps) {
  return (
    <div className="vh-state">
      <div className="vh-state__title">{title}</div>
      {body ? <div className="vh-state__body">{body}</div> : null}
      {action}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  body?: string;
  onRetry?: () => void;
}

export function ErrorState({ title = COPY.error, body, onRetry }: ErrorStateProps) {
  return (
    <div className="vh-state">
      <div className="vh-state__title">{title}</div>
      {body ? <div className="vh-state__body">{body}</div> : null}
      {onRetry ? (
        <Button onClick={onRetry} variant="outline">
          {COPY.retry}
        </Button>
      ) : null}
    </div>
  );
}

export function Skeleton({ width = '100%' }: { width?: string }) {
  return <div aria-hidden="true" className="vh-skeleton" style={{ width }} />;
}

export function LoadingState() {
  return (
    <div className="vh-state" role="status">
      <div className="vh-state__title">{COPY.loading}</div>
      <div className="vh-state__body vh-stack">
        <Skeleton />
        <Skeleton width="70%" />
        <Skeleton width="45%" />
      </div>
    </div>
  );
}
