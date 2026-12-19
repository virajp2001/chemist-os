/*
  Warnings:

  - You are about to drop the column `doctorName` on the `Customer` table. All the data in the column will be lost.
  - You are about to drop the column `medicalNotes` on the `Customer` table. All the data in the column will be lost.
  - You are about to drop the column `updatedAt` on the `Customer` table. All the data in the column will be lost.
  - You are about to drop the column `barcode` on the `Medicine` table. All the data in the column will be lost.
  - You are about to drop the column `batchNumber` on the `Medicine` table. All the data in the column will be lost.
  - You are about to drop the column `brandName` on the `Medicine` table. All the data in the column will be lost.
  - You are about to drop the column `expiryDate` on the `Medicine` table. All the data in the column will be lost.
  - You are about to drop the column `prescriptionNeeded` on the `Medicine` table. All the data in the column will be lost.
  - You are about to drop the column `purchasePrice` on the `Medicine` table. All the data in the column will be lost.
  - You are about to drop the column `sellingPrice` on the `Medicine` table. All the data in the column will be lost.
  - You are about to drop the column `stockQuantity` on the `Medicine` table. All the data in the column will be lost.
  - The `category` column on the `Medicine` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - You are about to drop the column `fileUrl` on the `Prescription` table. All the data in the column will be lost.
  - You are about to drop the column `issuedAt` on the `Prescription` table. All the data in the column will be lost.
  - You are about to drop the column `issuedBy` on the `Prescription` table. All the data in the column will be lost.
  - You are about to drop the column `saleId` on the `Return` table. All the data in the column will be lost.
  - You are about to drop the column `totalRefund` on the `Return` table. All the data in the column will be lost.
  - You are about to drop the column `createdAt` on the `ReturnItem` table. All the data in the column will be lost.
  - You are about to drop the column `unitPrice` on the `ReturnItem` table. All the data in the column will be lost.
  - You are about to drop the column `discountTotal` on the `Sale` table. All the data in the column will be lost.
  - You are about to drop the column `grandTotal` on the `Sale` table. All the data in the column will be lost.
  - You are about to drop the column `invoiceNumber` on the `Sale` table. All the data in the column will be lost.
  - You are about to drop the column `soldById` on the `Sale` table. All the data in the column will be lost.
  - You are about to drop the column `status` on the `Sale` table. All the data in the column will be lost.
  - You are about to drop the column `taxTotal` on the `Sale` table. All the data in the column will be lost.
  - You are about to drop the column `createdAt` on the `SaleItem` table. All the data in the column will be lost.
  - You are about to drop the column `discount` on the `SaleItem` table. All the data in the column will be lost.
  - You are about to drop the column `taxAmount` on the `SaleItem` table. All the data in the column will be lost.
  - You are about to drop the column `unitPrice` on the `SaleItem` table. All the data in the column will be lost.
  - You are about to drop the column `medicineId` on the `StockMovement` table. All the data in the column will be lost.
  - You are about to drop the column `reference` on the `StockMovement` table. All the data in the column will be lost.
  - You are about to drop the column `companyName` on the `Supplier` table. All the data in the column will be lost.
  - You are about to drop the column `contactPerson` on the `Supplier` table. All the data in the column will be lost.
  - You are about to drop the column `paymentTerms` on the `Supplier` table. All the data in the column will be lost.
  - You are about to drop the column `updatedAt` on the `Supplier` table. All the data in the column will be lost.
  - You are about to drop the `Alert` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Expense` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Payment` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `PurchaseOrder` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `PurchaseOrderItem` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Setting` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[phone]` on the table `Customer` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[saleId]` on the table `Prescription` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[returnNumber]` on the table `Return` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[billNumber]` on the table `Sale` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `imageUrl` to the `Prescription` table without a default value. This is not possible if the table is not empty.
  - Added the required column `uploadedBy` to the `Prescription` table without a default value. This is not possible if the table is not empty.
  - Added the required column `originalSaleId` to the `Return` table without a default value. This is not possible if the table is not empty.
  - Added the required column `processedBy` to the `Return` table without a default value. This is not possible if the table is not empty.
  - Added the required column `refundAmount` to the `Return` table without a default value. This is not possible if the table is not empty.
  - Added the required column `refundMode` to the `Return` table without a default value. This is not possible if the table is not empty.
  - Added the required column `returnNumber` to the `Return` table without a default value. This is not possible if the table is not empty.
  - Made the column `reason` on table `Return` required. This step will fail if there are existing NULL values in that column.
  - Added the required column `batchId` to the `ReturnItem` table without a default value. This is not possible if the table is not empty.
  - Added the required column `pricePerUnit` to the `ReturnItem` table without a default value. This is not possible if the table is not empty.
  - Added the required column `saleItemId` to the `ReturnItem` table without a default value. This is not possible if the table is not empty.
  - Added the required column `totalPrice` to the `ReturnItem` table without a default value. This is not possible if the table is not empty.
  - Added the required column `amountPaid` to the `Sale` table without a default value. This is not possible if the table is not empty.
  - The required column `billNumber` was added to the `Sale` table with a prisma-level default value. This is not possible if the table is not empty. Please add this column as optional, then populate it before making it required.
  - Added the required column `subtotal` to the `Sale` table without a default value. This is not possible if the table is not empty.
  - Added the required column `totalAmount` to the `Sale` table without a default value. This is not possible if the table is not empty.
  - Added the required column `userId` to the `Sale` table without a default value. This is not possible if the table is not empty.
  - Added the required column `batchId` to the `SaleItem` table without a default value. This is not possible if the table is not empty.
  - Added the required column `pricePerUnit` to the `SaleItem` table without a default value. This is not possible if the table is not empty.
  - Added the required column `totalPrice` to the `SaleItem` table without a default value. This is not possible if the table is not empty.
  - Added the required column `batchId` to the `StockMovement` table without a default value. This is not possible if the table is not empty.
  - Added the required column `userId` to the `StockMovement` table without a default value. This is not possible if the table is not empty.
  - Changed the type of `type` on the `StockMovement` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Added the required column `name` to the `Supplier` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "Category" AS ENUM ('TABLET', 'SYRUP', 'INJECTION', 'CAPSULE', 'CREAM', 'DROPS', 'POWDER', 'DEVICE', 'OTHER');

-- CreateEnum
CREATE TYPE "UnitType" AS ENUM ('STRIP', 'BOTTLE', 'BOX', 'PIECE', 'VIAL', 'TUBE', 'SACHET');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('IN', 'OUT', 'ADJUSTMENT', 'RETURN');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('CASH', 'UPI', 'CREDIT', 'CARD');

-- CreateEnum
CREATE TYPE "ReturnReason" AS ENUM ('WRONG_MEDICINE', 'DOCTOR_CHANGED', 'DAMAGED', 'EXPIRED', 'OTHER');

-- DropForeignKey
ALTER TABLE "Expense" DROP CONSTRAINT "Expense_createdById_fkey";

-- DropForeignKey
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_saleId_fkey";

-- DropForeignKey
ALTER TABLE "Prescription" DROP CONSTRAINT "Prescription_customerId_fkey";

-- DropForeignKey
ALTER TABLE "PurchaseOrder" DROP CONSTRAINT "PurchaseOrder_createdById_fkey";

-- DropForeignKey
ALTER TABLE "PurchaseOrder" DROP CONSTRAINT "PurchaseOrder_supplierId_fkey";

-- DropForeignKey
ALTER TABLE "PurchaseOrderItem" DROP CONSTRAINT "PurchaseOrderItem_medicineId_fkey";

-- DropForeignKey
ALTER TABLE "PurchaseOrderItem" DROP CONSTRAINT "PurchaseOrderItem_purchaseOrderId_fkey";

-- DropForeignKey
ALTER TABLE "Return" DROP CONSTRAINT "Return_saleId_fkey";

-- DropForeignKey
ALTER TABLE "ReturnItem" DROP CONSTRAINT "ReturnItem_medicineId_fkey";

-- DropForeignKey
ALTER TABLE "Sale" DROP CONSTRAINT "Sale_prescriptionId_fkey";

-- DropForeignKey
ALTER TABLE "Sale" DROP CONSTRAINT "Sale_soldById_fkey";

-- DropForeignKey
ALTER TABLE "StockMovement" DROP CONSTRAINT "StockMovement_medicineId_fkey";

-- DropIndex
DROP INDEX "Medicine_barcode_key";

-- DropIndex
DROP INDEX "Sale_invoiceNumber_key";

-- AlterTable
ALTER TABLE "Customer" DROP COLUMN "doctorName",
DROP COLUMN "medicalNotes",
DROP COLUMN "updatedAt",
ADD COLUMN     "isWalkIn" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Medicine" DROP COLUMN "barcode",
DROP COLUMN "batchNumber",
DROP COLUMN "brandName",
DROP COLUMN "expiryDate",
DROP COLUMN "prescriptionNeeded",
DROP COLUMN "purchasePrice",
DROP COLUMN "sellingPrice",
DROP COLUMN "stockQuantity",
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "requiresRx" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "unitType" "UnitType" NOT NULL DEFAULT 'STRIP',
ADD COLUMN     "unitsPerPack" INTEGER NOT NULL DEFAULT 10,
ALTER COLUMN "manufacturer" DROP NOT NULL,
DROP COLUMN "category",
ADD COLUMN     "category" "Category" NOT NULL DEFAULT 'TABLET',
ALTER COLUMN "minStockLevel" SET DEFAULT 10;

-- AlterTable
ALTER TABLE "Prescription" DROP COLUMN "fileUrl",
DROP COLUMN "issuedAt",
DROP COLUMN "issuedBy",
ADD COLUMN     "doctorName" TEXT,
ADD COLUMN     "imageUrl" TEXT NOT NULL,
ADD COLUMN     "isVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "saleId" TEXT,
ADD COLUMN     "uploadedBy" TEXT NOT NULL,
ALTER COLUMN "customerId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Return" DROP COLUMN "saleId",
DROP COLUMN "totalRefund",
ADD COLUMN     "originalSaleId" TEXT NOT NULL,
ADD COLUMN     "processedBy" TEXT NOT NULL,
ADD COLUMN     "refundAmount" DOUBLE PRECISION NOT NULL,
ADD COLUMN     "refundMode" "PaymentMode" NOT NULL,
ADD COLUMN     "returnNumber" TEXT NOT NULL,
ALTER COLUMN "reason" SET NOT NULL;

-- AlterTable
ALTER TABLE "ReturnItem" DROP COLUMN "createdAt",
DROP COLUMN "unitPrice",
ADD COLUMN     "batchId" TEXT NOT NULL,
ADD COLUMN     "pricePerUnit" DOUBLE PRECISION NOT NULL,
ADD COLUMN     "saleItemId" TEXT NOT NULL,
ADD COLUMN     "totalPrice" DOUBLE PRECISION NOT NULL;

-- AlterTable
ALTER TABLE "Sale" DROP COLUMN "discountTotal",
DROP COLUMN "grandTotal",
DROP COLUMN "invoiceNumber",
DROP COLUMN "soldById",
DROP COLUMN "status",
DROP COLUMN "taxTotal",
ADD COLUMN     "amountPaid" DOUBLE PRECISION NOT NULL,
ADD COLUMN     "billNumber" TEXT NOT NULL,
ADD COLUMN     "changeReturned" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "discountPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "isCredit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isHeld" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isVoided" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "paymentMode" "PaymentMode" NOT NULL DEFAULT 'CASH',
ADD COLUMN     "shiftId" TEXT,
ADD COLUMN     "subtotal" DOUBLE PRECISION NOT NULL,
ADD COLUMN     "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "totalAmount" DOUBLE PRECISION NOT NULL,
ADD COLUMN     "upiReference" TEXT,
ADD COLUMN     "userId" TEXT NOT NULL,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedBy" TEXT;

-- AlterTable
ALTER TABLE "SaleItem" DROP COLUMN "createdAt",
DROP COLUMN "discount",
DROP COLUMN "taxAmount",
DROP COLUMN "unitPrice",
ADD COLUMN     "batchId" TEXT NOT NULL,
ADD COLUMN     "isLoose" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "loosePricePerUnit" DOUBLE PRECISION,
ADD COLUMN     "pricePerUnit" DOUBLE PRECISION NOT NULL,
ADD COLUMN     "totalPrice" DOUBLE PRECISION NOT NULL;

-- AlterTable
ALTER TABLE "StockMovement" DROP COLUMN "medicineId",
DROP COLUMN "reference",
ADD COLUMN     "batchId" TEXT NOT NULL,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "saleId" TEXT,
ADD COLUMN     "userId" TEXT NOT NULL,
DROP COLUMN "type",
ADD COLUMN     "type" "MovementType" NOT NULL;

-- AlterTable
ALTER TABLE "Supplier" DROP COLUMN "companyName",
DROP COLUMN "contactPerson",
DROP COLUMN "paymentTerms",
DROP COLUMN "updatedAt",
ADD COLUMN     "address" TEXT,
ADD COLUMN     "contact" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "name" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'CASHIER';

-- DropTable
DROP TABLE "Alert";

-- DropTable
DROP TABLE "Expense";

-- DropTable
DROP TABLE "Payment";

-- DropTable
DROP TABLE "PurchaseOrder";

-- DropTable
DROP TABLE "PurchaseOrderItem";

-- DropTable
DROP TABLE "Setting";

-- DropEnum
DROP TYPE "PaymentMethod";

-- DropEnum
DROP TYPE "PrescriptionStatus";

-- DropEnum
DROP TYPE "StockMovementType";

-- CreateTable
CREATE TABLE "Batch" (
    "id" TEXT NOT NULL,
    "medicineId" TEXT NOT NULL,
    "supplierId" TEXT,
    "batchNumber" TEXT NOT NULL,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "quantityIn" INTEGER NOT NULL,
    "quantityLeft" INTEGER NOT NULL,
    "purchasePrice" DOUBLE PRECISION NOT NULL,
    "mrp" DOUBLE PRECISION NOT NULL,
    "sellingPrice" DOUBLE PRECISION NOT NULL,
    "supplierInvoice" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HeldBill" (
    "id" TEXT NOT NULL,
    "holdNumber" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "customerId" TEXT,
    "subtotal" DOUBLE PRECISION NOT NULL,
    "discount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "note" TEXT,
    "heldBy" TEXT NOT NULL,
    "heldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HeldBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "openingCash" DOUBLE PRECISION NOT NULL,
    "closingCash" DOUBLE PRECISION,
    "expectedCash" DOUBLE PRECISION,
    "difference" DOUBLE PRECISION,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "cashSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "upiSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cardSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "creditSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalReturns" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalBills" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DayClose" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "totalSales" DOUBLE PRECISION NOT NULL,
    "cashSales" DOUBLE PRECISION NOT NULL,
    "upiSales" DOUBLE PRECISION NOT NULL,
    "cardSales" DOUBLE PRECISION NOT NULL,
    "creditSales" DOUBLE PRECISION NOT NULL,
    "totalReturns" DOUBLE PRECISION NOT NULL,
    "totalBills" INTEGER NOT NULL,
    "openingCash" DOUBLE PRECISION NOT NULL,
    "closingCash" DOUBLE PRECISION NOT NULL,
    "expectedCash" DOUBLE PRECISION NOT NULL,
    "difference" DOUBLE PRECISION NOT NULL,
    "closedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DayClose_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Batch_expiryDate_idx" ON "Batch"("expiryDate");

-- CreateIndex
CREATE INDEX "Batch_batchNumber_idx" ON "Batch"("batchNumber");

-- CreateIndex
CREATE UNIQUE INDEX "HeldBill_holdNumber_key" ON "HeldBill"("holdNumber");

-- CreateIndex
CREATE UNIQUE INDEX "DayClose_date_key" ON "DayClose"("date");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_phone_key" ON "Customer"("phone");

-- CreateIndex
CREATE INDEX "Customer_phone_idx" ON "Customer"("phone");

-- CreateIndex
CREATE INDEX "Medicine_name_idx" ON "Medicine"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Prescription_saleId_key" ON "Prescription"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "Return_returnNumber_key" ON "Return"("returnNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_billNumber_key" ON "Sale"("billNumber");

-- CreateIndex
CREATE INDEX "Sale_createdAt_idx" ON "Sale"("createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_createdAt_idx" ON "StockMovement"("createdAt");

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_medicineId_fkey" FOREIGN KEY ("medicineId") REFERENCES "Medicine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HeldBill" ADD CONSTRAINT "HeldBill_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prescription" ADD CONSTRAINT "Prescription_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Return" ADD CONSTRAINT "Return_originalSaleId_fkey" FOREIGN KEY ("originalSaleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
