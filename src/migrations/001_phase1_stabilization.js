export const up = async (sequelize, transaction) => {
  // 1. Alter invoice_items.quantity from INTEGER to NUMERIC(10, 2)
  console.log('Migrating invoice_items.quantity to NUMERIC(10, 2)...');
  await sequelize.query(`
    ALTER TABLE invoice_items 
    ALTER COLUMN quantity TYPE NUMERIC(10, 2) USING quantity::numeric(10, 2);
  `, { transaction });

  // 2. Also ensure products.stockQuantity supports decimal increments/decrements
  console.log('Migrating products.stockQuantity to NUMERIC(10, 2)...');
  await sequelize.query(`
    ALTER TABLE products 
    ALTER COLUMN "stockQuantity" TYPE NUMERIC(10, 2) USING "stockQuantity"::numeric(10, 2);
  `, { transaction });

  // 3. Create invoice_sequences table for atomic per-tenant invoice numbering
  console.log('Creating invoice_sequences table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS invoice_sequences (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "prefix" VARCHAR(50) NOT NULL DEFAULT 'TXB',
      "lastNumber" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT "invoice_sequences_userId_prefix_uq" UNIQUE ("userId", "prefix")
    );
  `, { transaction });

  // Seed existing sequences based on max existing invoice numbers per user
  await sequelize.query(`
    INSERT INTO invoice_sequences ("userId", "prefix", "lastNumber", "createdAt", "updatedAt")
    SELECT 
      "userId",
      'TXB' as prefix,
      COUNT(id) as "lastNumber",
      NOW() as "createdAt",
      NOW() as "updatedAt"
    FROM invoices
    GROUP BY "userId"
    ON CONFLICT ("userId", "prefix") DO NOTHING;
  `, { transaction });

  // 4. Remove duplicate global unique constraints on invoices.invoiceNumber created by alter: true
  console.log('Cleaning up duplicate invoiceNumber global constraints...');
  const [constraints] = await sequelize.query(`
    SELECT conname 
    FROM pg_constraint 
    WHERE conrelid = 'invoices'::regclass 
      AND contype = 'u' 
      AND conname LIKE 'invoices_invoiceNumber_key%';
  `, { transaction });

  for (const c of constraints) {
    console.log(`Dropping redundant constraint: ${c.conname}`);
    await sequelize.query(`
      ALTER TABLE invoices DROP CONSTRAINT IF EXISTS "${c.conname}";
    `, { transaction });
  }

  // 5. Add unique compound constraint/index on (userId, invoiceNumber)
  console.log('Adding composite unique constraint on invoices(userId, invoiceNumber)...');
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "invoices_userId_invoiceNumber_uq" 
    ON invoices ("userId", "invoiceNumber");
  `, { transaction });

  // 6. Helpful indexes for performance
  console.log('Creating performance indexes on invoices and products...');
  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_invoices_user_date" 
    ON invoices ("userId", "invoiceDate" DESC);
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_products_user_barcode" 
    ON products ("userId", "barcode");
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_products_user_code" 
    ON products ("userId", "productCode");
  `, { transaction });
};

export const down = async (sequelize, transaction) => {
  // Revert operations if needed
  await sequelize.query(`DROP INDEX IF EXISTS "invoices_userId_invoiceNumber_uq";`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS invoice_sequences;`, { transaction });
};
