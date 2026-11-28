-- Domain integration: overtime agent usernames and durable idempotency keys.
ALTER TABLE "overtime_agents" ADD COLUMN "telegramUsername" TEXT;

CREATE TABLE "idempotency_keys" (
    "key" TEXT NOT NULL,
    "value" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "idempotency_keys_expiresAt_idx" ON "idempotency_keys"("expiresAt");
