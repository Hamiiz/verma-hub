import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  LoadingState,
  Select,
  Textarea,
  Toast,
} from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api } from '../../lib/api';
import { COPY } from '../../lib/copy';

interface FeedbackStats {
  totalUsers: number;
  bannedUsers: number;
  anonymousUsers: number;
  anonymousPercent: string;
  categories: string[];
}

interface Category {
  id: number;
  name: string;
}

interface ReplyRoute {
  messageId: number;
  senderLabel: string;
  createdAt: string;
}

export function FeedbackAdmin() {
  const action = useAdminAction();
  const [stats, setStats] = useState<FeedbackStats | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [routes, setRoutes] = useState<ReplyRoute[]>([]);
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [removeName, setRemoveName] = useState('');
  const [banId, setBanId] = useState('');
  const [banReason, setBanReason] = useState('');
  const [replyId, setReplyId] = useState('');
  const [replyText, setReplyText] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextStats, nextCategories, nextRoutes] = await Promise.all([
        api<FeedbackStats>('/api/feedback/stats'),
        api<{ categories: Category[] }>('/api/feedback/categories'),
        api<{ routes: ReplyRoute[] }>('/api/feedback/reply-routes'),
      ]);
      setStats(nextStats);
      setCategories(nextCategories.categories);
      setRoutes(nextRoutes.routes);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : COPY.error);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!loaded) {
    return <LoadingState />;
  }

  return (
    <div className="vh-stack">
      <Toast message={loadError} tone="error" />
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      {stats ? (
        <div className="vh-grid vh-grid--3">
          <Card compact className="vh-metric">
            <span className="vh-metric__value">{stats.totalUsers}</span>
            <span className="vh-metric__label">Users</span>
          </Card>
          <Card compact className="vh-metric">
            <span className="vh-metric__value">{stats.bannedUsers}</span>
            <span className="vh-metric__label">Banned</span>
          </Card>
          <Card compact className="vh-metric">
            <span className="vh-metric__value">{stats.anonymousPercent}%</span>
            <span className="vh-metric__label">Anonymous</span>
          </Card>
        </div>
      ) : null}

      <div className="vh-admin-grid">
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Reply To Feedback</h2>
            <Badge accent>Sealed routes</Badge>
          </div>
          <p className="vh-muted">
            Select the admin message. The reply follows its one-shot sealed route.
          </p>
          <div className="vh-stack">
            <Field label="Admin message" htmlFor="feedback-reply-route">
              <Select
                id="feedback-reply-route"
                onChange={(event) => setReplyId(event.target.value)}
                value={replyId}
              >
                <option value="">Select a route</option>
                {routes.map((route) => (
                  <option key={route.messageId} value={route.messageId}>
                    {route.senderLabel} · {route.messageId}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Reply" htmlFor="feedback-reply-text">
              <Textarea
                id="feedback-reply-text"
                onChange={(event) => setReplyText(event.target.value)}
                rows={4}
                value={replyText}
              />
            </Field>
          </div>
          <div className="vh-form-actions">
            <Button
              disabled={!replyId || !replyText.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(async () => {
                  const result = await api<{ ok: boolean }>('/api/feedback/reply', {
                    method: 'POST',
                    body: JSON.stringify({ messageId: Number(replyId), text: replyText }),
                  });
                  if (!result.ok) throw new Error('That route is no longer available.');
                  setReplyId('');
                  setReplyText('');
                  await load();
                }, 'Reply queued.')
              }
              variant="primary"
            >
              Send Reply
            </Button>
          </div>
        </Card>

        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Categories</h2>
          </div>
          <div className="vh-row">
            {categories.map((category) => (
              <Badge key={category.id}>{category.name}</Badge>
            ))}
          </div>
          <div className="vh-inline-form vh-section">
            <Field label="Add" htmlFor="feedback-category-add">
              <Input
                id="feedback-category-add"
                onChange={(event) => setCategoryName(event.target.value)}
                value={categoryName}
              />
            </Field>
            <Button
              disabled={!categoryName.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(async () => {
                  const result = await api<{ categories: Category[] }>('/api/feedback/categories/create', {
                    method: 'POST',
                    body: JSON.stringify({ name: categoryName }),
                  });
                  setCategories(result.categories);
                  setCategoryName('');
                }, 'Category added.')
              }
            >
              Add Category
            </Button>
          </div>
          <div className="vh-inline-form">
            <Field label="Remove" htmlFor="feedback-category-remove">
              <Select
                id="feedback-category-remove"
                onChange={(event) => setRemoveName(event.target.value)}
                value={removeName}
              >
                <option value="">Select a category</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.name}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              disabled={!removeName}
              loading={action.busy}
              onClick={() =>
                void action.run(async () => {
                  const result = await api<{ categories: Category[] }>('/api/feedback/categories/remove', {
                    method: 'POST',
                    body: JSON.stringify({ name: removeName }),
                  });
                  setCategories(result.categories);
                  setRemoveName('');
                }, 'Category removed.')
              }
              variant="danger"
            >
              Remove Category
            </Button>
          </div>
        </Card>
      </div>

      <div className="vh-admin-grid">
        <Card>
          <h2 className="vh-section__title">Moderation</h2>
          <div className="vh-form-grid">
            <Field label="Telegram ID" htmlFor="feedback-ban-id">
              <Input
                id="feedback-ban-id"
                inputMode="numeric"
                onChange={(event) => setBanId(event.target.value)}
                value={banId}
              />
            </Field>
            <Field label="Reason" htmlFor="feedback-ban-reason">
              <Input
                id="feedback-ban-reason"
                onChange={(event) => setBanReason(event.target.value)}
                value={banReason}
              />
            </Field>
          </div>
          <div className="vh-form-actions">
            <Button
              disabled={!banId.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(
                  () =>
                    api('/api/feedback/ban', {
                      method: 'POST',
                      body: JSON.stringify({ telegramId: banId, reason: banReason || undefined }),
                    }),
                  'User banned.',
                )
              }
              variant="danger"
            >
              Ban User
            </Button>
            <Button
              disabled={!banId.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(
                  () =>
                    api('/api/feedback/unban', {
                      method: 'POST',
                      body: JSON.stringify({ telegramId: banId }),
                    }),
                  'User unbanned.',
                )
              }
            >
              Unban User
            </Button>
          </div>
        </Card>

        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Open Routes</h2>
            <Button loading={action.busy} onClick={() => void load()} variant="ghost">
              Refresh
            </Button>
          </div>
          <DataTable
            columns={[
              { key: 'label', header: 'Sender', render: (row) => row.senderLabel },
              { key: 'message', header: 'Message', render: (row) => String(row.messageId) },
              {
                key: 'created',
                header: 'Created',
                render: (row) => new Date(row.createdAt).toLocaleString(),
              },
            ]}
            emptyTitle="No open routes"
            getRowKey={(row) => row.messageId}
            rows={routes}
          />
        </Card>
      </div>
    </div>
  );
}
