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

export interface SkeletonProps {
  width?: string;
  height?: string;
  radius?: string;
  className?: string;
}

export function Skeleton({ width = '100%', height, radius, className = '' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={['vh-skeleton', className].filter(Boolean).join(' ')}
      style={{ width, height, borderRadius: radius }}
    />
  );
}

/** Skeleton block shaped like a data table header plus rows. */
export function SkeletonTable({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="vh-skeleton-table">
      <Skeleton height="12px" width="30%" />
      {Array.from({ length: rows }, (_, index) => (
        <div className="vh-skeleton-table__row" key={index}>
          <Skeleton height="14px" width={`${72 - index * 8}%`} />
          <Skeleton height="14px" width="18%" />
        </div>
      ))}
    </div>
  );
}

export function LoadingState() {
  return (
    <div aria-busy="true" className="vh-loading" role="status">
      <span className="vh-visually-hidden">{COPY.loading}</span>
      <div aria-hidden="true" className="vh-loading__row">
        {[0, 1, 2].map((index) => (
          <div className="vh-loading__metric" key={index}>
            <Skeleton height="18px" width={index === 1 ? '78%' : '54%'} />
            <Skeleton height="10px" width="38%" />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="vh-loading__panel">
        <Skeleton height="14px" width="34%" />
        <SkeletonTable rows={3} />
      </div>
    </div>
  );
}
