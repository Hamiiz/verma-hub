CREATE TABLE "upload_reconciliations" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "sheetName" TEXT,
    "fileName" TEXT,
    "sourceFilePath" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdBy" TEXT,
    "rowsJson" JSONB NOT NULL,
    "errorsJson" JSONB NOT NULL,
    "summaryJson" JSONB NOT NULL,
    "decisionsJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "upload_reconciliations_pkey" PRIMARY KEY ("id")
);
