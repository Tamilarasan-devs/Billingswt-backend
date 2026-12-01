export const up = async (sequelize, transaction) => {
  // 1. Create customers table
  console.log('Creating customers table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customers (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "customerName" VARCHAR(255) NOT NULL,
      "mobileNumber" VARCHAR(50) NOT NULL,
      "email" VARCHAR(255),
      "address" TEXT,
      "city" VARCHAR(100),
      "state" VARCHAR(100),
      "gstin" VARCHAR(50),
      "openingBalance" NUMERIC(12, 2) DEFAULT 0.00,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  // Add composite index to customers (userId, mobileNumber)
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "customers_userId_mobile_uq" 
    ON customers ("userId", "mobileNumber");
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_customers_userId_name" 
    ON customers ("userId", "customerName");
  `, { transaction });

  // 2. Add customerId to invoices table (optional foreign key)
  console.log('Adding customerId to invoices table...');
  await sequelize.query(`
    ALTER TABLE invoices 
    ADD COLUMN IF NOT EXISTS "customerId" UUID REFERENCES customers(id) ON DELETE SET NULL;
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_invoices_customerId" 
    ON invoices ("customerId");
  `, { transaction });

  // 3. Create purchases table
  console.log('Creating purchases table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS purchases (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "supplierId" UUID,
      "supplierName" VARCHAR(255),
      "purchaseNumber" VARCHAR(100) NOT NULL,
      "purchaseDate" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "subtotal" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "discount" NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
      "taxAmount" NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
      "totalAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "paymentStatus" VARCHAR(50) NOT NULL DEFAULT 'PAID',
      "paymentMethod" VARCHAR(50) NOT NULL DEFAULT 'Cash',
      "notes" TEXT,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "purchases_userId_purchaseNumber_uq" 
    ON purchases ("userId", "purchaseNumber");
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_purchases_user_date" 
    ON purchases ("userId", "purchaseDate" DESC);
  `, { transaction });

  // 4. Create purchase_items table
  console.log('Creating purchase_items table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS purchase_items (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "purchaseId" UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      "productId" UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
      "quantity" NUMERIC(10, 2) NOT NULL,
      "purchasePrice" NUMERIC(10, 2) NOT NULL,
      "totalAmount" NUMERIC(12, 2) NOT NULL,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_purchase_items_purchaseId" 
    ON purchase_items ("purchaseId");
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_purchase_items_productId" 
    ON purchase_items ("productId");
  `, { transaction });

  // 5. Create purchase_sequences table
  console.log('Creating purchase_sequences table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS purchase_sequences (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "prefix" VARCHAR(50) NOT NULL DEFAULT 'PUR',
      "lastNumber" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT "purchase_sequences_userId_prefix_uq" UNIQUE ("userId", "prefix")
    );
  `, { transaction });

  // 6. Create stock_movements table
  console.log('Creating stock_movements table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "productId" UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      "movementType" VARCHAR(50) NOT NULL,
      "quantity" NUMERIC(10, 2) NOT NULL,
      "previousStock" NUMERIC(10, 2) NOT NULL,
      "newStock" NUMERIC(10, 2) NOT NULL,
      "referenceId" VARCHAR(255),
      "referenceType" VARCHAR(50),
      "reason" TEXT,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_stock_movements_user_product" 
    ON stock_movements ("userId", "productId");
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_stock_movements_user_created" 
    ON stock_movements ("userId", "createdAt" DESC);
  `, { transaction });
};

export const down = async (sequelize, transaction) => {
  await sequelize.query(`DROP TABLE IF EXISTS stock_movements;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS purchase_items;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS purchases;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS purchase_sequences;`, { transaction });
  await sequelize.query(`ALTER TABLE invoices DROP COLUMN IF EXISTS "customerId";`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS customers;`, { transaction });
};
