# koyeb.com: design rules

A dark interface on a near-black neutral background where a green accent marks the next step. Type is Anton set tight at large sizes, corners are fully rounded on controls, and depth comes from borders and surface tone rather than shadows.

## Principles

### One accent, used sparingly

Reserve the green accent (#2eff9b) for primary actions, links and active states.

_Why:_ It covers only 4% of the measured page, so wherever it appears it reads as the next step.

### Flat surfaces, drawn edges

Separate surfaces with 1px borders in #050405, not shadows.

_Why:_ No visible shadows were measured, so depth comes from lines and tone shifts, which keeps the page calm.

### Big type, quiet body

Pair 64px headings in Anton with 14px body text in ui-sans-serif.

_Why:_ A 4.6× jump between headline and body creates strong hierarchy with few elements.

### A steady rhythm

Space everything on the 8px grid: 8, 16, 24, 32px.

_Why:_ 70% of measured spacing values fall on this grid, which is what makes the layout feel ordered.

### Rounded and approachable

Use pill shapes for buttons and chips, and 16px corners for containers.

_Why:_ Fully rounded shapes make up 56% of measured radii; they soften an otherwise structured page.

## Never

- **Never use drop shadows for depth.** No visible shadows were measured anywhere on the site.
- **Never introduce a second accent colour.** Only one saturated colour (#2eff9b) carries weight in the measured palette.
- **Never use positive letter-spacing on headings.** Large type is tightened, down to -0.031em on the biggest sizes.
- **Never animate longer than 150ms.** Every measured transition finishes within 150ms; slower motion would feel heavy here.
- **Never use spacing off the 8px grid.** 70% of measured spacing sits on it.

## Colour

- Dark theme: near-black neutral background (#00000000).
- Body text #e6e5de on the background reads at 16.6:1; secondary text uses #737373.
- Accent #2eff9b (green) with #00000000 text on top of it.

## Typography

- Anton for headings, ui-sans-serif for body.
- Scale: display 64px, h1 42px, h2 36px, h3 32px, h4 24px, h5 18px, h6 16px.
- Weights in use: 400, 700.
- Headings are tightened (-0.031em at 32px); body text keeps normal tracking.

## Shape and depth

- Radii: 4px (3%), 6px (3%), 8px (7%), 16px (30%), pill (56%).
- Borders: 1px in #050405.
- No shadows: elevation comes from surface tone and borders.
