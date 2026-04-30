-- CreateTable
CREATE TABLE "SalesRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "recordDate" TIMESTAMP(3) NOT NULL,
    "totalValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesRecordCategory" (
    "id" TEXT NOT NULL,
    "salesRecordId" TEXT NOT NULL,
    "categoryName" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "SalesRecordCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesRecordAggregate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "categoryName" TEXT NOT NULL,
    "totalValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "recordCount" INTEGER NOT NULL DEFAULT 0,
    "refreshedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesRecordAggregate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesRecord_tenantId_externalId_key" ON "SalesRecord"("tenantId", "externalId");

-- CreateIndex
CREATE INDEX "SalesRecord_tenantId_recordDate_idx" ON "SalesRecord"("tenantId", "recordDate");

-- CreateIndex
CREATE UNIQUE INDEX "SalesRecordCategory_salesRecordId_categoryName_key" ON "SalesRecordCategory"("salesRecordId", "categoryName");

-- CreateIndex
CREATE INDEX "SalesRecordCategory_salesRecordId_idx" ON "SalesRecordCategory"("salesRecordId");

-- CreateIndex
CREATE INDEX "SalesRecordCategory_categoryName_idx" ON "SalesRecordCategory"("categoryName");

-- CreateIndex
CREATE UNIQUE INDEX "SalesRecordAggregate_tenantId_period_categoryName_key" ON "SalesRecordAggregate"("tenantId", "period", "categoryName");

-- CreateIndex
CREATE INDEX "SalesRecordAggregate_tenantId_period_idx" ON "SalesRecordAggregate"("tenantId", "period");

-- AddForeignKey
ALTER TABLE "SalesRecordCategory" ADD CONSTRAINT "SalesRecordCategory_salesRecordId_fkey" FOREIGN KEY ("salesRecordId") REFERENCES "SalesRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
