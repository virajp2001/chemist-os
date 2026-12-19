-- AlterTable
ALTER TABLE "CustomerPayment" ADD COLUMN     "saleId" TEXT;

-- CreateIndex
CREATE INDEX "CustomerPayment_saleId_createdAt_idx" ON "CustomerPayment"("saleId", "createdAt");

-- AddForeignKey
ALTER TABLE "CustomerPayment" ADD CONSTRAINT "CustomerPayment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;
