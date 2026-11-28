# Motion and Interactions

Quick, quiet transitions (150ms), with signature motion that carries the personality: endless rail, hard blink.

- Default to 150ms transitions (100% of measured ones).
- Ease with cubic-bezier(0.4, 0, 0.2, 1).
- Animate all, color, background-color, border-color; avoid animating layout.
- Looping motion is slow and steady (several seconds per cycle), never frantic.
- Respect prefers-reduced-motion.

## Signature motion

The animations that make this site feel like itself. Recreate the behaviour with your own elements and content; the keyframes are the measured reference.

### Endless rail

A strip scrolls sideways forever, one pass every 86.4s, linear. It runs on its own, on list items, blocks.

```css
@keyframes scroll { 0% { transform: translateX(0%); } 100% { transform: translateX(-100%); } }
.scroll { animation: scroll 86400ms linear infinite; }
```

### Hard blink

Switches hard on and off every 1s, no fade (cursors and carets). It runs on its own, on blocks.

```css
@keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
.blink { animation: blink 1000ms steps(1) infinite; }
```

## Interactions

- **Hover** changes background colour (34% of hover rules), text colour (27% of hover rules), position or scale (15% of hover rules), shadow (7% of hover rules), border (5% of hover rules), opacity (2% of hover rules). Things rarely move on hover; they change colour.

## Measurements

- Durations: 150ms (100%)
- Easings: `cubic-bezier(0.4, 0, 0.2, 1)`
- Animated properties: all, color, background-color, border-color, outline-color, text-decoration-color, fill, stroke

Always respect `prefers-reduced-motion: reduce`.
