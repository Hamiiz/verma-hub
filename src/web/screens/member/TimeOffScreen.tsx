import { AppShell, Badge, Button, Card } from '../../components';

interface TimeOffScreenProps {
  onHome: () => void;
}

export function TimeOffScreen({ onHome }: TimeOffScreenProps) {
  return (
    <AppShell
      eyebrow="Availability"
      onHome={onHome}
      showBack
      subtitle="Review the module status and what is being prepared."
      title="Time Off"
    >
      <div className="vh-stack">
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Time Off workspace</h2>
            <Badge accent>In preparation</Badge>
          </div>
          <p className="vh-muted">
            This screen is available from Home and the bottom navigation. Request submission is not
            enabled yet because no approval workflow is connected.
          </p>
          <div className="vh-callout">
            <span className="vh-field__label">Current status</span>
            <span>
              Contact your supervisor for time-off requests until the approval workflow is released.
            </span>
          </div>
        </Card>

        <Card compact className="vh-stack">
          <span className="vh-field__label">Planned in this workspace</span>
          <ul className="vh-issue-list">
            <li>Request history with dates and reasons.</li>
            <li>Approval status you can follow without chasing updates.</li>
            <li>A single record aligned with your Telegram identity.</li>
          </ul>
        </Card>

        <div className="vh-form-actions">
          <Button onClick={onHome} variant="secondary">
            Back to Home
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
