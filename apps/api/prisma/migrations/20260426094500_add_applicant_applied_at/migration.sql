-- AlterTable
ALTER TABLE "Applicant"
ADD COLUMN "appliedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Applicant_tenantId_appliedAt_idx" ON "Applicant"("tenantId", "appliedAt");
