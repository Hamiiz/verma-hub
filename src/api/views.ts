interface AgentRow {
  telegramId: bigint | string;
  telegramUsername: string | null;
  agentName: string;
  createdAt: Date;
}

interface EventRow {
  id?: number;
  title: string;
  days: unknown;
  timeSlots: unknown;
  maxAgents: number | null;
  isOpen: boolean;
  disabledDays: unknown;
  allowedClasses: unknown;
  deadline: Date | null;
  closedAt?: Date | null;
  createdAt?: Date;
  groupChatId?: bigint | string | number;
  announcementMessageId?: bigint | string | number | null;
}

interface SignupRow {
  id: number;
  agentTelegramId: bigint | string;
  eventId: number;
  day: string;
  hours: { toString(): string } | number | string;
  classType: string;
  confirmedAt: Date;
  event?: EventRow;
}

export function overtimeEventView(event: EventRow) {
  return {
    ...(event.id === undefined ? {} : { id: event.id }),
    title: event.title,
    days: event.days,
    timeSlots: event.timeSlots,
    maxAgents: event.maxAgents,
    isOpen: event.isOpen,
    disabledDays: event.disabledDays,
    allowedClasses: event.allowedClasses,
    deadline: event.deadline ? event.deadline.toISOString() : null,
    ...(event.closedAt === undefined ? {} : { closedAt: event.closedAt ? event.closedAt.toISOString() : null }),
    createdAt: event.createdAt ? event.createdAt.toISOString() : null,
  };
}

export function overtimeAgentView(agent: AgentRow) {
  return {
    telegramId: agent.telegramId.toString(),
    telegramUsername: agent.telegramUsername,
    agentName: agent.agentName,
    createdAt: agent.createdAt.toISOString(),
  };
}

export function overtimeSignupView(signup: SignupRow) {
  return {
    id: signup.id,
    agentTelegramId: signup.agentTelegramId.toString(),
    eventId: signup.eventId,
    day: signup.day,
    hours: Number(signup.hours.toString()),
    classType: signup.classType,
    confirmedAt: signup.confirmedAt.toISOString(),
    ...(signup.event ? { event: overtimeEventView(signup.event) } : {}),
  };
}

export function overtimeSignupListView(signup: SignupRow & { agent?: { agentName: string } }) {
  return {
    ...overtimeSignupView(signup),
    ...(signup.agent ? { agentName: signup.agent.agentName } : {}),
  };
}
