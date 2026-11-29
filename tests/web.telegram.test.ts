import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

describe('Telegram Mini App runtime', () => {
  it('loads the Telegram WebApp script before the app entry', () => {
    expect(html).toContain('<script src="https://telegram.org/js/telegram-web-app.js"></script>');
    expect(html.indexOf('telegram-web-app.js')).toBeLessThan(
      html.indexOf('/src/web/main.tsx'),
    );
  });
});
