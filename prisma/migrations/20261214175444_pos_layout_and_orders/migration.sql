-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "barCol" INTEGER,
ADD COLUMN     "barRow" INTEGER,
ADD COLUMN     "color" TEXT,
ADD COLUMN     "modGroupId" TEXT;

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "color" TEXT,
ADD COLUMN     "folderId" TEXT,
ADD COLUMN     "gridCol" INTEGER,
ADD COLUMN     "gridRow" INTEGER;

-- AlterTable
ALTER TABLE "ModifierGroup" ADD COLUMN     "allowedPrefixes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "prefixPriceRules" JSONB,
ADD COLUMN     "type" TEXT;

-- CreateTable
CREATE TABLE "GridFolder" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT,
    "gridRow" INTEGER,
    "gridCol" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "GridFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModBarPin" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "categoryId" TEXT,
    "groupId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ModBarPin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "itemId" TEXT,
    "name" TEXT NOT NULL,
    "qty" INTEGER NOT NULL DEFAULT 1,
    "unitPriceCents" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderLineModifier" (
    "id" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "modifierId" TEXT,
    "extraId" TEXT,
    "groupId" TEXT,
    "name" TEXT NOT NULL,
    "prefix" TEXT,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'attached',
    "parentDividerId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OrderLineModifier_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GridFolder_categoryId_idx" ON "GridFolder"("categoryId");

-- CreateIndex
CREATE INDEX "ModBarPin_storeId_idx" ON "ModBarPin"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_storeId_number_key" ON "Order"("storeId", "number");

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_modGroupId_fkey" FOREIGN KEY ("modGroupId") REFERENCES "ModifierGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "GridFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GridFolder" ADD CONSTRAINT "GridFolder_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModBarPin" ADD CONSTRAINT "ModBarPin_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModBarPin" ADD CONSTRAINT "ModBarPin_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModBarPin" ADD CONSTRAINT "ModBarPin_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ModifierGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLineModifier" ADD CONSTRAINT "OrderLineModifier_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "OrderLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
