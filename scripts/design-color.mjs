export function normalizeHex(input) {
  const raw = String(input).trim().replace(/^#/, '');
  const hex = raw.length === 8 ? raw.slice(0, 6) : raw;
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return hex.split('').map((c) => c + c).join('').toLowerCase();
  }
  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    throw new Error(`Unsupported colour value: ${input}`);
  }
  return hex.toLowerCase();
}

export function hexToRgb(input) {
  const value = parseInt(normalizeHex(input), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function rgbToHex({ r, g, b }) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return [clamp(r), clamp(g), clamp(b)]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
}

function linearChannel(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(input) {
  const { r, g, b } = hexToRgb(input);
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b);
}

export function contrastRatio(a, b) {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export function mix(from, to, amount) {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const ratio = Math.max(0, Math.min(1, amount));
  return `#${rgbToHex({
    r: a.r + (b.r - a.r) * ratio,
    g: a.g + (b.g - a.g) * ratio,
    b: a.b + (b.b - a.b) * ratio,
  })}`;
}

export function bestTextColor(background, choices = ['#000000', '#ffffff']) {
  return choices.reduce((best, candidate) =>
    contrastRatio(candidate, background) > contrastRatio(best, background) ? candidate : best,
  );
}

export function darkenUntilContrast(color, background, minRatio, maxSteps = 100) {
  for (let step = 0; step <= maxSteps; step += 1) {
    const candidate = mix(color, '#000000', step / maxSteps);
    if (contrastRatio(candidate, background) >= minRatio) return candidate;
  }
  return mix(color, '#000000', 1);
}

export function shiftUntilContrast(color, backgrounds, minRatio, toward, maxSteps = 100) {
  const targets = Array.isArray(backgrounds) ? backgrounds : [backgrounds];
  for (let step = 0; step <= maxSteps; step += 1) {
    const candidate = mix(color, toward, step / maxSteps);
    if (targets.every((target) => contrastRatio(candidate, target) >= minRatio)) return candidate;
  }
  return mix(color, toward, 1);
}
