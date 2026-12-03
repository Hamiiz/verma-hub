import type { ClassCode, DayName } from './constants';

export interface OtEvent {
  id: number;
  title: string;
  createdByTelegramId: bigint;
  days: DayName[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  isOpen: boolean;
  disabledDays: string[];
  allowedClasses: string[];
  deadline: Date | null;
  closedAt: Date | null;
  groupChatId: bigint;
  announcementMessageId: bigint | null;
  finalListPostedAt: Date | null;
  createdAt: Date;
}

export interface OtAgent {
  telegramId: bigint;
  telegramUsername: string | null;
  agentName: string;
  createdAt: Date;
}

export interface OtSignup {
  id: number;
  agentTelegramId: bigint;
  agentName: string;
  eventId: number;
  /** Present when the query joined the event row (agent history views). */
  eventTitle?: string;
  day: string;
  hours: number;
  classType: ClassCode | string;
  confirmedAt: Date;
}

export interface OtAdminRow {
  telegramId: bigint;
  telegramUsername: string | null;
  telegramName: string | null;
  addedBy: bigint;
  addedAt: Date;
}

export type SignupStatus =
  | 'created'
  | 'exists'
  | 'gone'
  | 'closed'
  | 'day_disabled'
  | 'class_not_allowed'
  | 'duplicate_day'
  | 'full';

export type OtStep =
  | 'pick_event'
  | 'ask_name'
  | 'pick_days'
  | 'pick_hours'
  | 'pick_class'
  | 'confirm'
  | 'admin_edit_select'
  | 'admin_title'
  | 'admin_days'
  | 'admin_slots'
  | 'admin_slot_custom'
  | 'admin_max'
  | 'admin_deadline'
  | 'admin_classes'
  | 'admin_review';

export interface OtSession {
  version: 1;
  mode: 'user' | 'admin';
  step: OtStep;
  sessionId: string;
  expiresAt: number;

  // Shared
  eventId?: number;
  agentName?: string;
  agentKnown?: boolean;
  allowedClassCodes?: string[];
  eventDays?: string[];
  disabledDays?: string[];
  blockedOtherOtDays?: string[];
  closedAdminDays?: string[];
  signupTimeSlots?: Record<string, number[]>;
  selectedDays?: string[];
  pendingDays?: string[];
  currentHoursDay?: string;
  dayHours?: Record<string, number>;
  classType?: string;

  // Event picker (user)
  openEventIds?: number[];

  // Admin create/edit wizard
  isEditing?: boolean;
  editEventId?: number;
  title?: string;
  adminSelectedDays?: string[];
  adminTimeSlots?: Record<string, number[]>;
  adminPendingDays?: string[];
  adminCurrentSlotDay?: string;
  adminMaxAgents?: number | null;
  adminExistingDeadline?: string | null;
  adminPendingDeadline?: string | null;
  adminAllowedClasses?: string[];
  adminFinalDays?: string[];
  adminFinalTimeSlots?: Record<string, number[]>;
  adminFinalAllowedClasses?: string[];

  // Admin day closure
  disabledayPending?: string[];

  // Cleanup preview
  cleanupSession?: string;
  cleanupDays?: number;
  cleanupEventIds?: number[];
}

export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function numberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'number' ? item : Number(item)))
    .filter((item) => Number.isFinite(item));
}

export function timeSlots(value: unknown): Record<string, number[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, number[]> = {};
  for (const [key, slots] of Object.entries(value as Record<string, unknown>)) {
    result[key] = numberArray(slots);
  }
  return result;
}
