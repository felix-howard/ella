-- AlterEnum
ALTER TYPE "TipReminderKind" ADD VALUE 'YEAR_SIGN';

-- CreateTable
CREATE TABLE "TipYearFormerSignature" (
    "id" TEXT NOT NULL,
    "tipYearId" TEXT NOT NULL,
    "signedName" TEXT NOT NULL,
    "signaturePngKey" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL,
    "signerIpAddress" TEXT,
    "signerUserAgent" TEXT,
    "signedCashTotal" DECIMAL(12,2) NOT NULL,
    "signedCardTotal" DECIMAL(12,2) NOT NULL,
    "signedEntriesHash" TEXT NOT NULL,
    "clearedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clearedSource" "TipSource" NOT NULL,
    "clearedByStaffId" TEXT,

    CONSTRAINT "TipYearFormerSignature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TipYearFormerSignature_tipYearId_clearedAt_idx" ON "TipYearFormerSignature"("tipYearId", "clearedAt");

-- CreateIndex
CREATE INDEX "TipYearFormerSignature_clearedByStaffId_idx" ON "TipYearFormerSignature"("clearedByStaffId");

-- AddForeignKey
ALTER TABLE "TipYearFormerSignature" ADD CONSTRAINT "TipYearFormerSignature_tipYearId_fkey" FOREIGN KEY ("tipYearId") REFERENCES "TipYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipYearFormerSignature" ADD CONSTRAINT "TipYearFormerSignature_clearedByStaffId_fkey" FOREIGN KEY ("clearedByStaffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
