import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppShell, Button, Field, Input, Modal, NavBar } from '../src/web/components';
import { overflowNavItems, primaryNavItems } from '../src/web/lib/navigation';

describe('Mini App component behavior', () => {
  it('marks a loading button busy, disabled, and preserves its accessible name', () => {
    const html = renderToStaticMarkup(
      createElement(Button, { 'aria-label': 'Save changes', loading: true, variant: 'primary' }, 'Save'),
    );

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-label="Save changes"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('Working');
  });

  it('associates a field label with its control and exposes errors as status text', () => {
    const html = renderToStaticMarkup(
      createElement(
        Field,
        {
          error: 'Name is required',
          htmlFor: 'agent-name',
          hint: 'Use the roster name',
          label: 'Roster name',
        },
        createElement(Input, { id: 'agent-name' }),
      ),
    );

    expect(html).toContain('<label class="vh-field__label" for="agent-name">Roster name</label>');
    expect(html).toContain('data-describedby="agent-name-error"');
    expect(html).toContain('id="agent-name-error"');
    expect(html).toContain('role="status"');
    expect(html).not.toContain('agent-name-hint');
  });

  it('renders a modal as a labelled dialog with actions', () => {
    const html = renderToStaticMarkup(
      createElement(
        Modal,
        {
          actions: createElement(Button, null, 'Confirm'),
          onClose: () => undefined,
          open: true,
          title: 'Confirm cleanup',
        },
        createElement('p', null, 'This is destructive.'),
      ),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toMatch(/aria-labelledby="[^"]+"/);
    expect(html).toContain('Confirm cleanup');
    expect(html).toContain('This is destructive.');
  });

  it('renders the app shell with a main landmark and home control', () => {
    const html = renderToStaticMarkup(
      createElement(
        AppShell,
        { onHome: () => undefined, title: 'Verma Hub' },
        createElement('p', null, 'Content'),
      ),
    );

    expect(html).toContain('aria-label="Go to Home"');
    expect(html).toContain('<main class="vh-main">');
    expect(html).toContain('Verma Hub');
    expect(html).toContain('Content');
  });

  it('keeps five primary nav items and moves the rest behind More', () => {
    expect(primaryNavItems(true)).toHaveLength(5);
    expect(overflowNavItems(true).map((item) => item.id)).toEqual(['admin']);
    expect(overflowNavItems(false)).toEqual([]);

    const html = renderToStaticMarkup(
      createElement(NavBar, {
        active: 'admin',
        canAdmin: true,
        onNavigate: () => undefined,
        visibleAppIds: ['feedback', 'overtime', 'incentives', 'timeoff'],
      }),
    );

    expect(html).toContain('More');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-current="page"');
  });
});
