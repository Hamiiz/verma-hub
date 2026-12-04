/** Canonical OT vocabulary, copied verbatim from the OTLock implementation. */
export const ALL_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export type DayName = (typeof ALL_DAYS)[number];

export const WEEKEND_DAYS = new Set<string>(['Saturday', 'Sunday']);

export const WEEKDAY_SLOTS = [2, 4] as const;
export const WEEKEND_SLOTS = [8, 10, 12] as const;

export const CLASS_TYPES = [
  ['DIALER', 'Dialer'],
  ['IB', 'IB'],
  ['TOPLIST', 'Toplist'],
  ['SUPERVISOR', 'Supervisor'],
] as const;

export type ClassCode = (typeof CLASS_TYPES)[number][0];

export const DEFAULT_CLASS_CODES: ClassCode[] = CLASS_TYPES.map(([code]) => code);

/** Fixed class order used by the legacy CSV export (note: not the picker order). */
export const CSV_CLASS_ORDER: ClassCode[] = ['TOPLIST', 'IB', 'DIALER', 'SUPERVISOR'];

export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

/** Signups shown per page in the interactive closure review. */
export const CLOSURE_PAGE_SIZE = 10;

export const OT_SESSION_TTL_MS = 60 * 60 * 1000;

export const OT_CALLBACKS = {
  signupMenu: 'ot:signup',
  myMenu: 'ot:my',
  dayToggle: 'uday_toggle',
  dayDisabled: 'uday_disabled',
  daysDone: 'udays_done',
  hour: 'uhour',
  class: 'uclass',
  confirm: 'uconfirm',
  adminDayToggle: 'day_toggle',
  adminDaysDone: 'days_done',
  slotToggle: 'slot_toggle',
  slotCustom: 'slot_custom',
  slotDone: 'slot_done',
  adminClassToggle: 'class_toggle',
  adminClassesDone: 'classes_done',
  reviewPublish: 'review_publish',
  reviewEdit: 'review_edit',
} as const;
