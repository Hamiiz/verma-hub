import { describe, expect, it } from 'vitest';
import { hubWizardConsumesText } from '../src/bot/handlers';

describe('hub text routing', () => {
  it('lets link, unlink and broadcast wizards claim the next text', () => {
    expect(hubWizardConsumesText('link')).toBe(true);
    expect(hubWizardConsumesText('unlink')).toBe(true);
    expect(hubWizardConsumesText('broadcast')).toBe(true);
  });

  it('leaves OT and other flows alone', () => {
    expect(hubWizardConsumesText('feedback')).toBe(false);
    expect(hubWizardConsumesText('upload')).toBe(false);
    expect(hubWizardConsumesText(undefined)).toBe(false);
  });
});
