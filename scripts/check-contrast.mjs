import {
  bestTextColor,
  contrastRatio,
  darkenUntilContrast,
  shiftUntilContrast,
} from './design-color.mjs';

const accent = '#2eff9b';
const lightAccent = darkenUntilContrast(accent, '#ffffff', 4.5);

const presets = [
  {
    name: 'Telegram dark',
    background: '#000000',
    surface: '#181618',
    text: '#e6e5de',
    muted: shiftUntilContrast('#737373', ['#000000', '#181618'], 4.5, '#e6e5de'),
    accent,
    onAccent: bestTextColor(accent),
  },
  {
    name: 'Telegram light',
    background: '#ffffff',
    surface: '#f4f4f4',
    text: '#17212b',
    muted: shiftUntilContrast('#707579', ['#ffffff', '#f4f4f4'], 4.5, '#17212b'),
    accent: lightAccent,
    onAccent: bestTextColor(lightAccent),
  },
];

const checks = [
  ['body text / background', 'text', 'background', 4.5],
  ['body text / surface', 'text', 'surface', 4.5],
  ['muted text / background', 'muted', 'background', 4.5],
  ['muted text / surface', 'muted', 'surface', 4.5],
  ['accent / background', 'accent', 'background', 3],
  ['accent / surface', 'accent', 'surface', 3],
  ['on-accent / accent', 'onAccent', 'accent', 4.5],
];

let failures = 0;
for (const preset of presets) {
  console.log(`${preset.name} (accent ${preset.accent})`);
  for (const [label, foreground, background, minimum] of checks) {
    const ratio = contrastRatio(preset[foreground], preset[background]);
    const ok = ratio >= minimum;
    if (!ok) failures += 1;
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${label}: ${ratio.toFixed(2)}:1 (minimum ${minimum}:1)`);
  }
}

if (failures > 0) {
  console.error(`${failures} contrast check(s) failed.`);
  process.exit(1);
}
console.log('All contrast checks passed.');
