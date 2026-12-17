-- CreateEnum
CREATE TYPE "TipReportPeriod" AS ENUM ('MONTH', 'YEAR');

-- CreateTable
CREATE TABLE "TipSalonReport" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "tipLogId" TEXT NOT NULL,
    "workplaceId" TEXT NOT NULL,
    "period" "TipReportPeriod" NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER,
    "cashAmount" DECIMAL(12,2) NOT NULL,
    "cardAmount" DECIMAL(12,2) NOT NULL,
    "entriesHash" TEXT NOT NULL,
    "sharedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TipSalonReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TipSalonReport_tipLogId_year_sharedAt_idx" ON "TipSalonReport"("tipLogId", "year", "sharedAt");

-- CreateIndex
CREATE INDEX "TipSalonReport_workplaceId_idx" ON "TipSalonReport"("workplaceId");

-- CreateIndex
CREATE INDEX "TipSalonReport_organizationId_idx" ON "TipSalonReport"("organizationId");

-- AddForeignKey
ALTER TABLE "TipSalonReport" ADD CONSTRAINT "TipSalonReport_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipSalonReport" ADD CONSTRAINT "TipSalonReport_tipLogId_organizationId_fkey" FOREIGN KEY ("tipLogId", "organizationId") REFERENCES "TipLog"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipSalonReport" ADD CONSTRAINT "TipSalonReport_workplaceId_tipLogId_fkey" FOREIGN KEY ("workplaceId", "tipLogId") REFERENCES "TipWorkplace"("id", "tipLogId") ON DELETE NO ACTION ON UPDATE CASCADE;
