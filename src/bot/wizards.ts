import { clearSession, getSession, setSession } from '../infra/session';

export type WizardKind = 'link' | 'unlink' | 'broadcast' | 'upload' | 'merge' | 'feedback' | 'ot_signup' | 'ot_admin';

/** Wizard state is stored flat so domain handlers can read payload fields directly. */
export type Wizard<P extends object = Record<string, unknown>> = {
  kind: WizardKind;
  expiresAt: number;
} & P;

const DEFAULT: Wizard = { kind: 'link', expiresAt: 0 };

/** Durable replacement for the old in-memory Map, safe across bot restarts. */
export async function setWizard<P extends object>(
  telegramId: string,
  kind: WizardKind,
  payload?: P,
): Promise<void> {
  await setSession(`${telegramId}:wizard`, {
    kind,
    expiresAt: Date.now() + 2 * 60_000,
    ...(payload ?? {}),
  });
}

export async function peekWizard<P extends object = Record<string, unknown>>(
  telegramId: string,
): Promise<Wizard<P> | undefined> {
  const wizard = await getSession<Wizard<P>>(`${telegramId}:wizard`, DEFAULT as Wizard<P>);
  if (!wizard.kind || wizard.expiresAt <= Date.now()) return undefined;
  return wizard;
}

export async function takeWizard<P extends object = Record<string, unknown>>(
  telegramId: string,
): Promise<Wizard<P> | undefined> {
  const wizard = await peekWizard<P>(telegramId);
  await clearSession(`${telegramId}:wizard`);
  return wizard;
}
