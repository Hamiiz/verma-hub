export function esc(value: unknown): string {
  return String(value ?? '').replace(/[_*`\[\]()]/g, '\\$&');
}

export function money(value: number): string {
  // Legacy used the host locale with a 2-digit minimum; keep that behaviour.
  return value.toLocaleString(undefined, { minimumFractionDigits: 2 });
}
