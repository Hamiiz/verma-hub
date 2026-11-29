import { useCallback, useEffect, useState } from 'react';
import {
  AppShell,
  Badge,
  Button,
  Card,
  Field,
  Input,
  Select,
  Tabs,
  Textarea,
  Toast,
} from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { ApiError, api, refreshSession, type Session } from '../../lib/api';
import { COPY } from '../../lib/copy';
import { haptic, telegramWebApp } from '../../lib/telegram';

interface Category {
  id: number;
  name: string;
}

interface FeedbackProfile {
  isAnonymousDefault: boolean;
  isBanned: boolean;
}

interface SubmissionResult {
  alias: string;
  anonymous: boolean;
  categoryName: string;
}

type FeedbackTab = 'submit' | 'settings';

interface FeedbackScreenProps {
  session: Session;
  onHome: () => void;
}

export function FeedbackScreen({ session, onHome }: FeedbackScreenProps) {
  const action = useAdminAction();
  const [tab, setTab] = useState<FeedbackTab>('submit');
  const [profile, setProfile] = useState<FeedbackProfile | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [content, setContent] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [anonymous, setAnonymous] = useState(true);
  const [result, setResult] = useState<SubmissionResult | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextProfile, nextCategories] = await Promise.all([
        api<FeedbackProfile>('/api/feedback/profile'),
        api<{ categories: Category[] }>('/api/feedback/categories'),
      ]);
      setProfile(nextProfile);
      setCategories(nextCategories.categories);
      setAnonymous(nextProfile.isAnonymousDefault);
      const user = telegramWebApp()?.initDataUnsafe.user;
      setFirstName((current) => current || user?.first_name || '');
      setLastName((current) => current || user?.last_name || '');
      setUsername((current) => current || user?.username || '');
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : COPY.error);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = () =>
    action.run(async () => {
      const next = await api<SubmissionResult>('/api/feedback/submit', {
        method: 'POST',
        body: JSON.stringify({
          content: content.trim(),
          anonymous,
          ...(categoryId ? { categoryId: Number(categoryId) } : {}),
        }),
      });
      setResult(next);
      setContent('');
      haptic('success');
    }, 'Report queued.');

  const saveIdentity = () =>
    action.run(async () => {
      await api('/api/feedback/identity', {
        method: 'POST',
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim() || null,
          username: username.trim() || null,
        }),
      });
      await refreshSession();
      await load();
    }, 'Identity saved.');

  const toggleDefault = () =>
    action.run(async () => {
      const next = await api<{ isAnonymous: boolean }>('/api/feedback/anonymous-default', {
        method: 'POST',
      });
      setProfile((current) => (current ? { ...current, isAnonymousDefault: next.isAnonymous } : current));
      setAnonymous(next.isAnonymous);
    }, 'Default updated.');

  const showError = (error: unknown) => {
    if (error instanceof ApiError && error.message) return error.message;
    return COPY.error;
  };

  return (
    <AppShell
      actions={<Button onClick={onHome} variant="ghost">Home</Button>}
      eyebrow="Feedback"
      onHome={onHome}
      showBack
      subtitle="Send a report with a fresh alias for every submission."
      title="Feedback"
    >
      <Toast message={loadError} tone="error" />
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      <Tabs
        items={[
          { id: 'submit', label: 'Submit' },
          { id: 'settings', label: 'Settings' },
        ]}
        label="Feedback sections"
        onChange={(value) => setTab(value as FeedbackTab)}
        value={tab}
      />

      {tab === 'submit' ? (
        <Card className="vh-section">
          <div className="vh-section__head">
            <h2 className="vh-section__title">New report</h2>
            {result ? <Badge accent>{result.alias}</Badge> : <Badge>Private</Badge>}
          </div>
          <div className="vh-form-grid">
            <Field htmlFor="feedback-category" label="Category">
              <Select
                id="feedback-category"
                onChange={(event) => setCategoryId(event.target.value)}
                value={categoryId}
              >
                <option value="">General</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field htmlFor="feedback-visibility" label="Visibility">
              <Select
                id="feedback-visibility"
                onChange={(event) => setAnonymous(event.target.value === 'anonymous')}
                value={anonymous ? 'anonymous' : 'identified'}
              >
                <option value="anonymous">Anonymous</option>
                <option value="identified">Identified</option>
              </Select>
            </Field>
          </div>
          <div className="vh-field vh-section">
            <label className="vh-field__label" htmlFor="feedback-content">Report</label>
            <Textarea
              id="feedback-content"
              maxLength={10_000}
              onChange={(event) => setContent(event.target.value)}
              placeholder="Describe the issue."
              rows={7}
              value={content}
            />
          </div>
          <div className="vh-form-actions">
            <Button
              disabled={!content.trim()}
              loading={action.busy}
              onClick={() => {
                void submit().catch(showError);
              }}
              variant="primary"
            >
              Send Report
            </Button>
          </div>
          {result ? (
            <div className="vh-state vh-section">
              <div className="vh-state__title">Report queued</div>
              <div className="vh-state__body">
                {result.categoryName} · {result.anonymous ? 'Anonymous' : 'Identified'} · {result.alias}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {tab === 'settings' ? (
        <div className="vh-section vh-stack">
          <Card>
            <div className="vh-section__head">
              <h2 className="vh-section__title">Display identity</h2>
              {profile?.isBanned ? <Badge>Restricted</Badge> : <Badge accent>Active</Badge>}
            </div>
            <p className="vh-muted">Used only when you choose an identified report.</p>
            <div className="vh-form-grid vh-form-grid--three vh-section">
              <Field htmlFor="feedback-first-name" label="First name">
                <Input
                  id="feedback-first-name"
                  onChange={(event) => setFirstName(event.target.value)}
                  value={firstName}
                />
              </Field>
              <Field htmlFor="feedback-last-name" label="Last name">
                <Input
                  id="feedback-last-name"
                  onChange={(event) => setLastName(event.target.value)}
                  value={lastName}
                />
              </Field>
              <Field htmlFor="feedback-username" label="Username">
                <Input
                  id="feedback-username"
                  onChange={(event) => setUsername(event.target.value)}
                  value={username}
                />
              </Field>
            </div>
            <div className="vh-form-actions">
              <Button loading={action.busy} onClick={() => void saveIdentity()} variant="primary">
                Save Identity
              </Button>
            </div>
          </Card>

          <Card>
            <div className="vh-section__head">
              <h2 className="vh-section__title">Anonymous default</h2>
              <Badge accent>{profile?.isAnonymousDefault ? 'Anonymous' : 'Identified'}</Badge>
            </div>
            <p className="vh-muted">Each report still asks for its own visibility choice.</p>
            <div className="vh-form-actions">
              <Button loading={action.busy} onClick={() => void toggleDefault()}>
                Switch Default
              </Button>
            </div>
          </Card>

          <Card compact>
            <div className="vh-title">Telegram ID</div>
            <code className="vh-mono">{session.telegramId}</code>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
