-- Verma Hub initial schema (Phase 1 foundation + incentive domain)
CREATE TABLE "users" (
    "telegramId" BIGINT NOT NULL,
    "username" TEXT,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "users_pkey" PRIMARY KEY ("telegramId")
);

CREATE TABLE "user_roles" (
    "telegramId" BIGINT NOT NULL,
    "scope" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "addedBy" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("telegramId","scope")
);

CREATE TABLE "feedback_profiles" (
    "telegramId" BIGINT NOT NULL,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "isBanned" BOOLEAN NOT NULL DEFAULT false,
    "banReason" TEXT,
    "bannedAt" TIMESTAMP(3),
    CONSTRAINT "feedback_profiles_pkey" PRIMARY KEY ("telegramId")
);

CREATE TABLE "feedback_categories" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedback_categories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "reply_routes" (
    "adminMessageId" BIGINT NOT NULL,
    "token" TEXT NOT NULL,
    "telegramId" BIGINT NOT NULL,
    "senderLabel" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reply_routes_pkey" PRIMARY KEY ("adminMessageId")
);

CREATE TABLE "employees" (
    "id" SERIAL NOT NULL,
    "nameId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "fatherName" TEXT NOT NULL,
    "grandfatherName" TEXT NOT NULL,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "employee_aliases" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "alias" TEXT NOT NULL,
    CONSTRAINT "employee_aliases_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "incentive_links" (
    "telegramId" BIGINT NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "isLinked" BOOLEAN NOT NULL DEFAULT true,
    "linkedAt" TIMESTAMP(3),
    "telegramUsername" TEXT,
    CONSTRAINT "incentive_links_pkey" PRIMARY KEY ("telegramId")
);

CREATE TABLE "incentives" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "month" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "incentives_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notifications" (
    "id" SERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "month" TEXT,
    "message" TEXT,
    "processedBy" TEXT NOT NULL,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "failCount" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "overtime_agents" (
    "telegramId" BIGINT NOT NULL,
    "agentName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "overtime_agents_pkey" PRIMARY KEY ("telegramId")
);

CREATE TABLE "overtime_events" (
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
    CONSTRAINT "overtime_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "overtime_signups" (
    "id" SERIAL NOT NULL,
    "agentTelegramId" BIGINT NOT NULL,
    "eventId" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "hours" DECIMAL(4,1) NOT NULL,
    "classType" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "overtime_signups_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bot_sessions" (
    "id" TEXT NOT NULL,
    "telegramId" BIGINT,
    "domain" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "bot_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "outbox_messages" (
    "id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "outbox_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
CREATE UNIQUE INDEX "feedback_categories_name_key" ON "feedback_categories"("name");
CREATE UNIQUE INDEX "reply_routes_token_key" ON "reply_routes"("token");
CREATE UNIQUE INDEX "employees_nameId_key" ON "employees"("nameId");
CREATE UNIQUE INDEX "employee_aliases_alias_key" ON "employee_aliases"("alias");
CREATE UNIQUE INDEX "incentive_links_employeeId_key" ON "incentive_links"("employeeId");
CREATE UNIQUE INDEX "incentives_employeeId_month_key" ON "incentives"("employeeId","month");
CREATE UNIQUE INDEX "overtime_signups_agentTelegramId_eventId_day_key" ON "overtime_signups"("agentTelegramId","eventId","day");

ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_telegramId_fkey" FOREIGN KEY ("telegramId") REFERENCES "users"("telegramId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feedback_profiles" ADD CONSTRAINT "feedback_profiles_telegramId_fkey" FOREIGN KEY ("telegramId") REFERENCES "users"("telegramId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employee_aliases" ADD CONSTRAINT "employee_aliases_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "incentive_links" ADD CONSTRAINT "incentive_links_telegramId_fkey" FOREIGN KEY ("telegramId") REFERENCES "users"("telegramId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "incentive_links" ADD CONSTRAINT "incentive_links_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "incentives" ADD CONSTRAINT "incentives_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "overtime_agents" ADD CONSTRAINT "overtime_agents_telegramId_fkey" FOREIGN KEY ("telegramId") REFERENCES "users"("telegramId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "overtime_signups" ADD CONSTRAINT "overtime_signups_agentTelegramId_fkey" FOREIGN KEY ("agentTelegramId") REFERENCES "overtime_agents"("telegramId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "overtime_signups" ADD CONSTRAINT "overtime_signups_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "overtime_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
