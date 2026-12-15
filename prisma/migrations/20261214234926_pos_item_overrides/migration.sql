-- AlterTable
ALTER TABLE "ItemGroupLink" ADD COLUMN     "allowedPrefixesOverride" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "posColorOverride" TEXT,
ADD COLUMN     "prefixPriceRulesOverride" JSONB,
ADD COLUMN     "prefixesOverrideSet" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "LinkExtraModifier" ADD COLUMN     "posColor" TEXT,
ADD COLUMN     "posHidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "posName" TEXT;

-- AlterTable
ALTER TABLE "ModifierOverride" ADD COLUMN     "posColorOverride" TEXT,
ADD COLUMN     "posHiddenOverride" BOOLEAN,
ADD COLUMN     "posNameOverride" TEXT;
