import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  bestTextColor,
  darkenUntilContrast,
  mix,
  normalizeHex,
  relativeLuminance,
  shiftUntilContrast,
} from './design-color.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'src', 'uitokens', 'tokens.json');
const outputPath = path.join(root, 'src', 'web', 'styles', 'tokens.css');
const tokens = JSON.parse(readFileSync(sourcePath, 'utf8'));

const colour = tokens.colour.dark;
const swatches = colour.swatches ?? [];
const cssHex = (value) => `#${normalizeHex(value)}`;
const byRole = (role, fallback) => swatches.find((s) => s.role === role)?.hex ?? fallback;
const neutrals = swatches
  .filter((s) => s.role === 'neutral')
  .sort((a, b) => relativeLuminance(a.hex) - relativeLuminance(b.hex));

const background = cssHex(byRole('background', '#000000'));
const surface = cssHex(neutrals[0]?.hex ?? '#181618');
const surfaceAlt = cssHex(neutrals[1]?.hex ?? '#2e2e2c');
const border = cssHex(colour.border ?? '#050405');
const text = cssHex(colour.text ?? '#e6e5de');
const muted = cssHex(colour['text-muted'] ?? '#737373');
const accentDark = cssHex(colour.accent ?? '#2eff9b');
const accentLight = darkenUntilContrast(accentDark, '#ffffff', 4.5);
const onAccentDark = bestTextColor(accentDark);
const onAccentLight = bestTextColor(accentLight);
const mutedDark = shiftUntilContrast(muted, [background, surface], 4.5, text);
const mutedLight = shiftUntilContrast('#707579', ['#ffffff', '#f4f4f4'], 4.5, '#17212b');
const duration = tokens.motion.durationsMs[0]?.ms ?? 150;
const easing = tokens.motion.easings[0]?.value ?? 'cubic-bezier(0.4, 0, 0.2, 1)';
const breakpointNames = ['xs', 'sm', 'md', 'lg', 'xl', '2xl'];
const radiusNames = ['xs', 'sm', 'md', 'lg', 'pill'];

const lines = [
  '/* Generated from src/uitokens/tokens.json. Do not edit by hand. */',
  ':root {',
  `  --vh-color-background: ${background};`,
  `  --vh-color-surface: ${surface};`,
  `  --vh-color-surface-alt: ${surfaceAlt};`,
  `  --vh-color-border: ${border};`,
  `  --vh-color-text: ${text};`,
  `  --vh-color-text-muted: ${muted};`,
  `  --vh-color-text-muted-dark: ${mutedDark};`,
  `  --vh-color-text-muted-light: ${mutedLight};`,
  `  --vh-color-accent-dark: ${accentDark};`,
  `  --vh-color-accent-dark-strong: ${mix(accentDark, '#000000', 0.12)};`,
  `  --vh-color-accent-dark-soft: ${mix(accentDark, '#000000', 0.2)};`,
  `  --vh-color-on-accent-dark: ${onAccentDark};`,
  `  --vh-color-accent-light: ${accentLight};`,
  `  --vh-color-accent-light-strong: ${mix(accentLight, '#000000', 0.12)};`,
  `  --vh-color-accent-light-soft: ${mix(accentLight, '#000000', 0.2)};`,
  `  --vh-color-on-accent-light: ${onAccentLight};`,
  `  --vh-font-body: ${tokens.typography.families.body ?? 'ui-sans-serif, system-ui, sans-serif'};`,
  `  --vh-font-display: '${tokens.typography.families.display ?? 'Anton'}', Impact, sans-serif;`,
  `  --vh-space-unit: ${tokens.spacing.basePx}px;`,
  '  --vh-space-0: 0px;',
];

tokens.spacing.scalePx.forEach((value, index) => {
  lines.push(`  --vh-space-${index + 1}: ${value}px;`);
});

tokens.typography.scale.forEach((item) => {
  lines.push(`  --vh-type-${item.name}-size: ${item.sizePx}px;`);
  lines.push(`  --vh-type-${item.name}-line: ${item.lineHeight};`);
  lines.push(`  --vh-type-${item.name}-tracking: ${item.letterSpacingEm}em;`);
  lines.push(`  --vh-type-${item.name}-weight: ${item.weight};`);
});

tokens.radius.forEach((item, index) => {
  lines.push(`  --vh-radius-${radiusNames[index] ?? `r${index + 1}`}: ${item.value};`);
});
lines.push('  --vh-radius-card: var(--vh-radius-lg);');
lines.push('  --vh-radius-control: var(--vh-radius-pill);');

tokens.borderWidths.forEach((width, index) => {
  lines.push(`  --vh-border-width-${index + 1}: ${width};`);
});
lines.push('  --vh-border-width: var(--vh-border-width-1);');
lines.push('  --vh-shadow-none: none;');
lines.push(`  --vh-duration-fast: ${duration}ms;`);
lines.push(`  --vh-easing-standard: ${easing};`);
lines.push(`  --vh-container-max: ${tokens.layout.containerPx}px;`);
lines.push(`  --vh-header-height: ${tokens.layout.header.heightPx}px;`);

tokens.breakpointsPx.forEach((value, index) => {
  lines.push(`  --vh-breakpoint-${breakpointNames[index] ?? `bp${index + 1}`}: ${value}px;`);
});
tokens.layout.flexGapsPx.forEach((value, index) => {
  lines.push(`  --vh-gap-${index + 1}: ${value}px;`);
});

lines.push(
  '  --vh-bg: var(--tg-theme-bg-color, var(--vh-color-background));',
  '  --vh-surface: var(--tg-theme-secondary-bg-color, var(--vh-color-surface));',
  '  /* Telegram theme bridge: inset surfaces follow the host theme in both schemes. */',
  '  --vh-surface-alt: color-mix(in srgb, var(--vh-text) 6%, var(--vh-bg));',
  '  --vh-input: var(--vh-surface-alt);',
  '  --vh-text: var(--tg-theme-text-color, var(--vh-color-text));',
  '  --vh-muted: var(--vh-color-text-muted-dark);',
  '  --vh-border: color-mix(in srgb, var(--vh-text) 12%, var(--vh-surface));',
  '  --vh-accent: var(--vh-color-accent-dark);',
  '  --vh-accent-strong: var(--vh-color-accent-dark-strong);',
  '  --vh-accent-soft: var(--vh-color-accent-dark-soft);',
  '  --vh-on-accent: var(--vh-color-on-accent-dark);',
  '  --vh-focus: var(--vh-accent);',
  '}',
  '',
  "/* Telegram light themes use a darker accent so it remains readable. */",
  ":root[data-vh-theme='light'] {",
  '  --vh-muted: var(--vh-color-text-muted-light);',
  '  --vh-accent: var(--vh-color-accent-light);',
  '  --vh-accent-strong: var(--vh-color-accent-light-strong);',
  '  --vh-accent-soft: var(--vh-color-accent-light-soft);',
  '  --vh-on-accent: var(--vh-color-on-accent-light);',
  '}',
  '',
);

mkdirSync(path.dirname(outputPath), { recursive: true });
writeFileSync(outputPath, lines.join('\n'), 'utf8');
console.log(`Generated ${path.relative(root, outputPath)} from ${path.relative(root, sourcePath)}.`);
