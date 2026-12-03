/** Idempotency keys shared by the OT flow and the outbox worker. */
export function groupPostGuardKey(eventId: number): string {
  return `otlock:group-posted:${eventId}`;
}
