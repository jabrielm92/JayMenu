-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "gridCols" INTEGER,
ADD COLUMN     "posHidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "posName" TEXT,
ADD COLUMN     "timeSlotIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "GridFolder" ADD COLUMN     "posHidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "timeSlotIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "posHidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "posName" TEXT,
ADD COLUMN     "posPopup" TEXT NOT NULL DEFAULT 'required',
ADD COLUMN     "timeSlotIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ItemGroupLink" ADD COLUMN     "posHidden" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ModBarPin" ADD COLUMN     "timeSlotIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Modifier" ADD COLUMN     "posColor" TEXT,
ADD COLUMN     "posHidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "posName" TEXT;

-- AlterTable
ALTER TABLE "ModifierGroup" ADD COLUMN     "posColor" TEXT,
ADD COLUMN     "posHidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "timeSlotIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "OrderLineModifier" ADD COLUMN     "part" INTEGER;

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "posSettings" JSONB;

-- CreateTable
CREATE TABLE "PosTimeSlot" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "days" INTEGER[],
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PosTimeSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GridShortcut" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "folderId" TEXT,
    "itemId" TEXT NOT NULL,
    "gridRow" INTEGER,
    "gridCol" INTEGER,
    "color" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "posHidden" BOOLEAN NOT NULL DEFAULT false,
    "timeSlotIds" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "GridShortcut_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PosTimeSlot_storeId_idx" ON "PosTimeSlot"("storeId");

-- CreateIndex
CREATE INDEX "GridShortcut_categoryId_idx" ON "GridShortcut"("categoryId");

-- CreateIndex
CREATE INDEX "GridShortcut_itemId_idx" ON "GridShortcut"("itemId");

-- AddForeignKey
ALTER TABLE "PosTimeSlot" ADD CONSTRAINT "PosTimeSlot_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GridShortcut" ADD CONSTRAINT "GridShortcut_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GridShortcut" ADD CONSTRAINT "GridShortcut_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "GridFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GridShortcut" ADD CONSTRAINT "GridShortcut_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
