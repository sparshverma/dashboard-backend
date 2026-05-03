-- AlterTable
ALTER TABLE "SalesRecord" ADD COLUMN     "covers" DOUBLE PRECISION,
ADD COLUMN     "foodCostPct" DOUBLE PRECISION,
ADD COLUMN     "laborCostPct" DOUBLE PRECISION,
ADD COLUMN     "netProfit" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "OnboardingSession" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "pluginScope" TEXT,
    "currentStep" TEXT,
    "answers" JSONB,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingStep" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "stepKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingSession_tenantId_key" ON "OnboardingSession"("tenantId");

-- CreateIndex
CREATE INDEX "OnboardingSession_status_updatedAt_idx" ON "OnboardingSession"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "OnboardingStep_sessionId_updatedAt_idx" ON "OnboardingStep"("sessionId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingStep_sessionId_stepKey_key" ON "OnboardingStep"("sessionId", "stepKey");

-- AddForeignKey
ALTER TABLE "OnboardingStep" ADD CONSTRAINT "OnboardingStep_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "OnboardingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
