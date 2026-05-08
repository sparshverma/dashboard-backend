-- AlterTable
ALTER TABLE "SalesRecord" ADD COLUMN     "channel" TEXT,
ADD COLUMN     "product" TEXT;

-- CreateIndex
CREATE INDEX "SalesRecord_tenantId_product_idx" ON "SalesRecord"("tenantId", "product");

-- CreateIndex
CREATE INDEX "SalesRecord_tenantId_channel_idx" ON "SalesRecord"("tenantId", "channel");
