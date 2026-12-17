/*
  Warnings:

  - A unique constraint covering the columns `[tipPhoneNumber]` on the table `Organization` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "TipLogStatus" AS ENUM ('INVITED', 'ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "TipSource" AS ENUM ('SMS', 'PORTAL', 'STAFF');

-- CreateEnum
CREATE TYPE "TipReminderKind" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "tipPhoneNumber" TEXT;

-- CreateTable
CREATE TABLE "TipLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "displayName" VARCHAR(120) NOT NULL,
    "language" "Language" NOT NULL DEFAULT 'VI',
    "timezone" VARCHAR(64) NOT NULL,
    "reminderTime" VARCHAR(5) NOT NULL DEFAULT '20:30',
    "reminderEnabled" BOOLEAN NOT NULL DEFAULT true,
    "status" "TipLogStatus" NOT NULL DEFAULT 'INVITED',
    "consentAt" TIMESTAMP(3),
    "consentSource" "TipSource",
    "optedOutAt" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipWorkplace" (
    "id" TEXT NOT NULL,
    "tipLogId" TEXT NOT NULL,
    "name" VARCHAR(120),
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipWorkplace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipEntry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "tipLogId" TEXT NOT NULL,
    "workplaceId" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "cashAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "cardAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "isDayOff" BOOLEAN NOT NULL DEFAULT false,
    "note" VARCHAR(500),
    "source" "TipSource" NOT NULL,
    "firstLoggedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipEntryRevision" (
    "id" TEXT NOT NULL,
    "tipLogId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "workplaceId" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "source" "TipSource" NOT NULL,
    "reason" VARCHAR(500),
    "actorStaffId" TEXT,
    "smsMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TipEntryRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipSmsMessage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "tipLogId" TEXT,
    "direction" "MessageDirection" NOT NULL,
    "phone" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "twilioSid" TEXT,
    "twilioStatus" TEXT,
    "processedAt" TIMESTAMP(3),
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipSmsMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipSmsSession" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "pending" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipSmsSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipPhoneOptOut" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "optedOutAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipPhoneOptOut_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipReminder" (
    "id" TEXT NOT NULL,
    "tipLogId" TEXT NOT NULL,
    "localDate" DATE NOT NULL,
    "kind" "TipReminderKind" NOT NULL,
    "sentAt" TIMESTAMP(3),
    "twilioSid" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TipReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TipYear" (
    "id" TEXT NOT NULL,
    "tipLogId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "signedName" TEXT,
    "signaturePngKey" TEXT,
    "signedAt" TIMESTAMP(3),
    "signerIpAddress" TEXT,
    "signerUserAgent" TEXT,
    "signedCashTotal" DECIMAL(12,2),
    "signedCardTotal" DECIMAL(12,2),
    "signedEntriesHash" TEXT,
    "lockedAt" TIMESTAMP(3),
    "lockedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipYear_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TipLog_clientId_key" ON "TipLog"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "TipLog_accessToken_key" ON "TipLog"("accessToken");

-- CreateIndex
CREATE INDEX "TipLog_organizationId_phone_idx" ON "TipLog"("organizationId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "TipLog_clientId_organizationId_key" ON "TipLog"("clientId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "TipLog_id_organizationId_key" ON "TipLog"("id", "organizationId");

-- CreateIndex
CREATE INDEX "TipWorkplace_tipLogId_idx" ON "TipWorkplace"("tipLogId");

-- CreateIndex
CREATE UNIQUE INDEX "TipWorkplace_id_tipLogId_key" ON "TipWorkplace"("id", "tipLogId");

-- One default workplace per tip log. Partial index: Prisma cannot express it and its drift check ignores it.
CREATE UNIQUE INDEX IF NOT EXISTS "TipWorkplace_tipLogId_default_key" ON "TipWorkplace"("tipLogId") WHERE "isDefault";

-- CreateIndex
CREATE INDEX "TipEntry_tipLogId_workDate_idx" ON "TipEntry"("tipLogId", "workDate");

-- CreateIndex
CREATE INDEX "TipEntry_organizationId_idx" ON "TipEntry"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "TipEntry_workplaceId_workDate_key" ON "TipEntry"("workplaceId", "workDate");

-- CreateIndex
CREATE UNIQUE INDEX "TipEntryRevision_smsMessageId_key" ON "TipEntryRevision"("smsMessageId");

-- CreateIndex
CREATE INDEX "TipEntryRevision_entryId_createdAt_idx" ON "TipEntryRevision"("entryId", "createdAt");

-- CreateIndex
CREATE INDEX "TipEntryRevision_tipLogId_workDate_idx" ON "TipEntryRevision"("tipLogId", "workDate");

-- CreateIndex
CREATE INDEX "TipEntryRevision_actorStaffId_idx" ON "TipEntryRevision"("actorStaffId");

-- CreateIndex
CREATE UNIQUE INDEX "TipSmsMessage_twilioSid_key" ON "TipSmsMessage"("twilioSid");

-- CreateIndex
CREATE INDEX "TipSmsMessage_organizationId_phone_createdAt_idx" ON "TipSmsMessage"("organizationId", "phone", "createdAt");

-- CreateIndex
CREATE INDEX "TipSmsMessage_tipLogId_idx" ON "TipSmsMessage"("tipLogId");

-- CreateIndex
CREATE INDEX "TipSmsMessage_direction_processedAt_createdAt_idx" ON "TipSmsMessage"("direction", "processedAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TipSmsSession_organizationId_phone_key" ON "TipSmsSession"("organizationId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "TipPhoneOptOut_organizationId_phone_key" ON "TipPhoneOptOut"("organizationId", "phone");

-- CreateIndex
CREATE INDEX "TipReminder_twilioSid_idx" ON "TipReminder"("twilioSid");

-- CreateIndex
CREATE UNIQUE INDEX "TipReminder_tipLogId_localDate_kind_key" ON "TipReminder"("tipLogId", "localDate", "kind");

-- CreateIndex
CREATE INDEX "TipYear_lockedById_idx" ON "TipYear"("lockedById");

-- CreateIndex
CREATE UNIQUE INDEX "TipYear_tipLogId_year_key" ON "TipYear"("tipLogId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_tipPhoneNumber_key" ON "Organization"("tipPhoneNumber");

-- AddForeignKey
ALTER TABLE "TipLog" ADD CONSTRAINT "TipLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipLog" ADD CONSTRAINT "TipLog_clientId_organizationId_fkey" FOREIGN KEY ("clientId", "organizationId") REFERENCES "Client"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipWorkplace" ADD CONSTRAINT "TipWorkplace_tipLogId_fkey" FOREIGN KEY ("tipLogId") REFERENCES "TipLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipEntry" ADD CONSTRAINT "TipEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipEntry" ADD CONSTRAINT "TipEntry_tipLogId_organizationId_fkey" FOREIGN KEY ("tipLogId", "organizationId") REFERENCES "TipLog"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipEntry" ADD CONSTRAINT "TipEntry_workplaceId_tipLogId_fkey" FOREIGN KEY ("workplaceId", "tipLogId") REFERENCES "TipWorkplace"("id", "tipLogId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipEntryRevision" ADD CONSTRAINT "TipEntryRevision_tipLogId_fkey" FOREIGN KEY ("tipLogId") REFERENCES "TipLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipEntryRevision" ADD CONSTRAINT "TipEntryRevision_actorStaffId_fkey" FOREIGN KEY ("actorStaffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipEntryRevision" ADD CONSTRAINT "TipEntryRevision_smsMessageId_fkey" FOREIGN KEY ("smsMessageId") REFERENCES "TipSmsMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipSmsMessage" ADD CONSTRAINT "TipSmsMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipSmsMessage" ADD CONSTRAINT "TipSmsMessage_tipLogId_organizationId_fkey" FOREIGN KEY ("tipLogId", "organizationId") REFERENCES "TipLog"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipSmsSession" ADD CONSTRAINT "TipSmsSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipPhoneOptOut" ADD CONSTRAINT "TipPhoneOptOut_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipReminder" ADD CONSTRAINT "TipReminder_tipLogId_fkey" FOREIGN KEY ("tipLogId") REFERENCES "TipLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipYear" ADD CONSTRAINT "TipYear_tipLogId_fkey" FOREIGN KEY ("tipLogId") REFERENCES "TipLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipYear" ADD CONSTRAINT "TipYear_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
