-- Scalable per-app visibility for the Mini App and bot entry points.
CREATE TABLE "app_visibility" (
    "appId" TEXT NOT NULL,
    "isHidden" BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" BIGINT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "app_visibility_pkey" PRIMARY KEY ("appId")
);

INSERT INTO "app_visibility" ("appId", "isHidden", "updatedAt") VALUES
    ('feedback', false, NOW()),
    ('overtime', false, NOW()),
    ('incentives', false, NOW()),
    ('timeoff', true, NOW());
