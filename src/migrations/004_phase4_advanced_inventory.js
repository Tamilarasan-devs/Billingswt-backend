export const up = async (sequelize, transaction) => {
  console.log('Running Phase 4 Advanced Inventory migrations...');

  // 1. Add Advanced Inventory fields to products
  console.log('Adding SKU, averageCost, minimumStockLevel, reorderQuantity, maximumStockLevel to products...');
  await sequelize.query(`
    ALTER TABLE products
      ADD COLUMN IF NOT EXISTS "sku" VARCHAR(100),
      ADD COLUMN IF NOT EXISTS "averageCost" NUMERIC(10, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS "minimumStockLevel" NUMERIC(10, 2) DEFAULT 5.00,
      ADD COLUMN IF NOT EXISTS "reorderQuantity" NUMERIC(10, 2) DEFAULT 10.00,
      ADD COLUMN IF NOT EXISTS "maximumStockLevel" NUMERIC(10, 2);
  `, { transaction });

  // Backfill products with safe defaults
  await sequelize.query(`
    UPDATE products
    SET 
      "sku" = COALESCE("sku", "productCode"),
      "averageCost" = CASE 
        WHEN "averageCost" IS NULL OR "averageCost" = 0 THEN COALESCE("purchasePrice", 0.00)
        ELSE "averageCost"
      END,
      "minimumStockLevel" = COALESCE("minimumStockLevel", 5.00),
      "reorderQuantity" = COALESCE("reorderQuantity", 10.00)
    WHERE "sku" IS NULL OR "averageCost" IS NULL OR "averageCost" = 0 OR "minimumStockLevel" IS NULL;
  `, { transaction });

  // Partial unique index for tenant-scoped barcode uniqueness (ignoring null and empty strings)
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_products_user_barcode_uq
      ON products ("userId", "barcode")
      WHERE "barcode" IS NOT NULL AND "barcode" != '';
  `, { transaction });

  // Index for low stock queries
  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS idx_products_user_stock_alerts
      ON products ("userId", "stockQuantity", "minimumStockLevel");
  `, { transaction });

  // 2. Add cost & audit columns to stock_movements
  console.log('Adding unitCost, totalCost, notes, and createdById to stock_movements...');
  await sequelize.query(`
    ALTER TABLE stock_movements
      ADD COLUMN IF NOT EXISTS "unitCost" NUMERIC(10, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS "totalCost" NUMERIC(12, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS "notes" TEXT,
      ADD COLUMN IF NOT EXISTS "createdById" UUID REFERENCES users(id) ON DELETE SET NULL;
  `, { transaction });

  // Drop previous movementType check constraint if exists
  await sequelize.query(`
    DO $$
    BEGIN
      ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_movementType_check;
      ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS "stock_movements_movementType_check";
    EXCEPTION
      WHEN undefined_object THEN NULL;
    END $$;
  `, { transaction });

  // Backfill stock_movements unitCost from products
  await sequelize.query(`
    UPDATE stock_movements sm
    SET 
      "unitCost" = COALESCE(p."purchasePrice", 0.00),
      "totalCost" = ROUND(sm.quantity * COALESCE(p."purchasePrice", 0.00), 2)
    FROM products p
    WHERE sm."productId" = p.id AND (sm."unitCost" IS NULL OR sm."unitCost" = 0);
  `, { transaction });

  // 3. Add COGS snapshot columns to invoice_items
  console.log('Adding unitCost and totalCost to invoice_items...');
  await sequelize.query(`
    ALTER TABLE invoice_items
      ADD COLUMN IF NOT EXISTS "unitCost" NUMERIC(10, 2) DEFAULT 0.00,
      ADD COLUMN IF NOT EXISTS "totalCost" NUMERIC(12, 2) DEFAULT 0.00;
  `, { transaction });

  // Backfill historical invoice_items COGS from products
  await sequelize.query(`
    UPDATE invoice_items ii
    SET 
      "unitCost" = COALESCE(p."purchasePrice", 0.00),
      "totalCost" = ROUND(ii.quantity * COALESCE(p."purchasePrice", 0.00), 2)
    FROM products p
    WHERE ii."productId" = p.id AND (ii."unitCost" IS NULL OR ii."unitCost" = 0);
  `, { transaction });

  // 4. Create stock_adjustments table
  console.log('Creating stock_adjustments table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS stock_adjustments (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "adjustmentNumber" VARCHAR(50) NOT NULL,
      "adjustmentDate" TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      "adjustmentType" VARCHAR(50) NOT NULL,
      "productId" UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      "quantity" NUMERIC(10, 2) NOT NULL,
      "previousStock" NUMERIC(10, 2) NOT NULL,
      "newStock" NUMERIC(10, 2) NOT NULL,
      "unitCost" NUMERIC(10, 2) DEFAULT 0.00,
      "totalCost" NUMERIC(12, 2) DEFAULT 0.00,
      "reason" TEXT NOT NULL,
      "notes" TEXT,
      "createdById" UUID REFERENCES users(id) ON DELETE SET NULL,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_stock_adj_user_date ON stock_adjustments ("userId", "adjustmentDate" DESC);
  `, { transaction });

  // 5. Create stock_adjustment_sequences table
  console.log('Creating stock_adjustment_sequences table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS stock_adjustment_sequences (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL,
      "prefix" VARCHAR(20) NOT NULL DEFAULT 'ADJ',
      "lastNumber" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT uq_stock_adj_seq_user_prefix UNIQUE ("userId", "prefix")
    );
  `, { transaction });

  // 6. Create inventory_alerts table
  console.log('Creating inventory_alerts table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS inventory_alerts (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "productId" UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      "alertType" VARCHAR(50) NOT NULL,
      "currentStock" NUMERIC(10, 2) NOT NULL,
      "threshold" NUMERIC(10, 2) NOT NULL,
      "isDismissed" BOOLEAN DEFAULT FALSE,
      "lastTriggeredAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT uq_inv_alerts_user_prod_type UNIQUE ("userId", "productId", "alertType")
    );
    CREATE INDEX IF NOT EXISTS idx_inv_alerts_user ON inventory_alerts ("userId", "isDismissed");
  `, { transaction });

  console.log('Phase 4 Advanced Inventory migrations completed successfully.');
};

export const down = async (sequelize, transaction) => {
  await sequelize.query(`
    DROP TABLE IF EXISTS inventory_alerts;
    DROP TABLE IF EXISTS stock_adjustment_sequences;
    DROP TABLE IF EXISTS stock_adjustments;
    DROP INDEX IF EXISTS idx_products_user_barcode_uq;
    DROP INDEX IF EXISTS idx_products_user_stock_alerts;
  `, { transaction });
};
