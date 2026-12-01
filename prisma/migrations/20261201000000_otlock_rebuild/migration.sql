-- Replace the legacy overtime-port tables with the isolated OTLock model.
DROP TABLE IF EXISTS "overtime_signups";
DROP TABLE IF EXISTS "overtime_agents";
DROP TABLE IF EXISTS "overtime_events";

DELETE FROM "app_visibility" WHERE "appId" = 'overtime';

CREATE TABLE "otlock_agents" (
    "telegramId" BIGINT NOT NULL,
    "telegramUsername" TEXT,
    "agentName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "otlock_agents_pkey" PRIMARY KEY ("telegramId")
);

CREATE TABLE "otlock_events" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "createdByTelegramId" BIGINT NOT NULL,
    "days" JSONB NOT NULL,
    "timeSlots" JSONB NOT NULL,
    "maxAgents" INTEGER,
    "isOpen" BOOLEAN NOT NULL DEFAULT true,
    "disabledDays" JSONB NOT NULL,
    "allowedClasses" JSONB NOT NULL,
    "deadline" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "groupChatId" BIGINT NOT NULL,
    "announcementMessageId" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "otlock_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "otlock_signups" (
    "id" SERIAL NOT NULL,
    "agentTelegramId" BIGINT NOT NULL,
    "eventId" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "hours" DECIMAL(4,1) NOT NULL,
    "classType" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "otlock_signups_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "otlock_admins" (
    "telegramId" BIGINT NOT NULL,
    "telegramUsername" TEXT,
    "telegramName" TEXT,
    "addedBy" BIGINT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "otlock_admins_pkey" PRIMARY KEY ("telegramId")
);

CREATE UNIQUE INDEX "otlock_signups_agentTelegramId_eventId_day_key" ON "otlock_signups"("agentTelegramId","eventId","day");

ALTER TABLE "otlock_agents" ADD CONSTRAINT "otlock_agents_telegramId_fkey" FOREIGN KEY ("telegramId") REFERENCES "users"("telegramId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "otlock_signups" ADD CONSTRAINT "otlock_signups_agentTelegramId_fkey" FOREIGN KEY ("agentTelegramId") REFERENCES "otlock_agents"("telegramId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "otlock_signups" ADD CONSTRAINT "otlock_signups_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "otlock_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
