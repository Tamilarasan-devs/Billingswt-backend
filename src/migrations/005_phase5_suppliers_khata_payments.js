export const up = async (sequelize, transaction) => {
  // 1. Add optional granular permissions column on users for role/financial permission checks
  console.log('Adding permissions column to users...');
  await sequelize.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS "permissions" JSONB;
  `, { transaction });

  // 2. Create suppliers table
  console.log('Creating suppliers table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS suppliers (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "supplierName" VARCHAR(255) NOT NULL,
      "businessName" VARCHAR(255),
      "mobileNumber" VARCHAR(50) NOT NULL,
      "alternateMobile" VARCHAR(50),
      "email" VARCHAR(255),
      "gstin" VARCHAR(50),
      "address" TEXT,
      "city" VARCHAR(100),
      "state" VARCHAR(100),
      "stateCode" VARCHAR(10),
      "pincode" VARCHAR(20),
      "openingBalance" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "notes" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "suppliers_userId_mobile_uq"
    ON suppliers ("userId", "mobileNumber");
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_suppliers_user_active_name"
    ON suppliers ("userId", "isActive", "supplierName");
  `, { transaction });

  // 3. Enhance purchases table for supplier links, invoice reference, paid/outstanding tracking, idempotency
  console.log('Enhancing purchases table...');
  await sequelize.query(`
    ALTER TABLE purchases
    ADD COLUMN IF NOT EXISTS "supplierInvoiceNumber" VARCHAR(100),
    ADD COLUMN IF NOT EXISTS "paidAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "outstandingAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "dueDate" TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS "idempotencyKey" VARCHAR(255),
    ADD COLUMN IF NOT EXISTS "createdById" UUID;
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_purchases_user_supplier"
    ON purchases ("userId", "supplierId");
  `, { transaction });

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "idx_purchases_user_idempotency_uq"
    ON purchases ("userId", "idempotencyKey")
    WHERE "idempotencyKey" IS NOT NULL AND "idempotencyKey" <> '';
  `, { transaction });

  // Safe backfill on any existing purchases without changing original totals or payment dates
  await sequelize.query(`
    UPDATE purchases
    SET
      "paidAmount" = CASE
        WHEN "paymentStatus" = 'PAID' THEN "totalAmount"
        ELSE 0.00
      END,
      "outstandingAmount" = CASE
        WHEN "paymentStatus" IN ('PENDING', 'UNPAID') THEN "totalAmount"
        ELSE 0.00
      END
    WHERE "paidAmount" = 0.00 AND "outstandingAmount" = 0.00 AND "totalAmount" > 0;
  `, { transaction });

  // 4. Create supplier_payments, supplier_payment_allocations, and supplier_payment_sequences
  console.log('Creating supplier payment tables...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS supplier_payments (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "supplierId" UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
      "purchaseId" UUID REFERENCES purchases(id) ON DELETE SET NULL,
      "paymentNumber" VARCHAR(100) NOT NULL,
      "paymentDate" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "amount" NUMERIC(12, 2) NOT NULL,
      "allocatedAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "unallocatedAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "paymentMethod" VARCHAR(50) NOT NULL DEFAULT 'Cash',
      "transactionReference" VARCHAR(255),
      "notes" TEXT,
      "status" VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
      "reversalReason" TEXT,
      "reversedAt" TIMESTAMP WITH TIME ZONE,
      "reversedById" UUID,
      "idempotencyKey" VARCHAR(255),
      "createdById" UUID,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "supplier_payments_user_number_uq"
    ON supplier_payments ("userId", "paymentNumber");
  `, { transaction });

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "supplier_payments_user_idempotency_uq"
    ON supplier_payments ("userId", "idempotencyKey")
    WHERE "idempotencyKey" IS NOT NULL AND "idempotencyKey" <> '';
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_supplier_payments_user_supplier"
    ON supplier_payments ("userId", "supplierId", "paymentDate" DESC);
  `, { transaction });

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS supplier_payment_allocations (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "supplierPaymentId" UUID NOT NULL REFERENCES supplier_payments(id) ON DELETE CASCADE,
      "purchaseId" UUID NOT NULL REFERENCES purchases(id) ON DELETE RESTRICT,
      "allocatedAmount" NUMERIC(12, 2) NOT NULL,
      "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_supplier_alloc_payment"
    ON supplier_payment_allocations ("supplierPaymentId");
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_supplier_alloc_purchase"
    ON supplier_payment_allocations ("purchaseId");
  `, { transaction });

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS supplier_payment_sequences (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "prefix" VARCHAR(50) NOT NULL DEFAULT 'SPAY',
      "lastNumber" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT "supplier_payment_sequences_userId_prefix_uq" UNIQUE ("userId", "prefix")
    );
  `, { transaction });

  // 5. Enhance customers table for Khata credit controls
  console.log('Enhancing customers table...');
  await sequelize.query(`
    ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS "creditLimit" NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS "creditStatus" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS "lastPaymentDate" TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "notes" TEXT;
  `, { transaction });

  // 6. Enhance invoices table for credit sales, partial payment & due tracking
  console.log('Enhancing invoices table...');
  await sequelize.query(`
    ALTER TABLE invoices
    ADD COLUMN IF NOT EXISTS "paidAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "outstandingAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "paymentStatus" VARCHAR(30) NOT NULL DEFAULT 'PAID',
    ADD COLUMN IF NOT EXISTS "dueDate" TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS "idempotencyKey" VARCHAR(255),
    ADD COLUMN IF NOT EXISTS "createdById" UUID;
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_invoices_user_payment_status"
    ON invoices ("userId", "paymentStatus");
  `, { transaction });

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "idx_invoices_user_idempotency_uq"
    ON invoices ("userId", "idempotencyKey")
    WHERE "idempotencyKey" IS NOT NULL AND "idempotencyKey" <> '';
  `, { transaction });

  // Safe initialization for existing historical invoices (preserving original amounts and not inventing payment ledgers)
  await sequelize.query(`
    UPDATE invoices
    SET
      "paidAmount" = CASE WHEN "status" = 'ACTIVE' THEN "grandTotal" ELSE 0.00 END,
      "outstandingAmount" = 0.00,
      "paymentStatus" = CASE WHEN "status" = 'CANCELLED' THEN 'CANCELLED' ELSE 'PAID' END
    WHERE "paidAmount" = 0.00 AND "outstandingAmount" = 0.00;
  `, { transaction });

  // 7. Create customer_payments, customer_payment_allocations, and customer_payment_sequences
  console.log('Creating customer payment tables...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_payments (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "customerId" UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      "invoiceId" UUID REFERENCES invoices(id) ON DELETE SET NULL,
      "paymentNumber" VARCHAR(100) NOT NULL,
      "paymentDate" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "amount" NUMERIC(12, 2) NOT NULL,
      "allocatedAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "unallocatedAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "paymentMethod" VARCHAR(50) NOT NULL DEFAULT 'Cash',
      "transactionReference" VARCHAR(255),
      "notes" TEXT,
      "status" VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
      "reversalReason" TEXT,
      "reversedAt" TIMESTAMP WITH TIME ZONE,
      "reversedById" UUID,
      "idempotencyKey" VARCHAR(255),
      "createdById" UUID,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "customer_payments_user_number_uq"
    ON customer_payments ("userId", "paymentNumber");
  `, { transaction });

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "customer_payments_user_idempotency_uq"
    ON customer_payments ("userId", "idempotencyKey")
    WHERE "idempotencyKey" IS NOT NULL AND "idempotencyKey" <> '';
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_customer_payments_user_customer"
    ON customer_payments ("userId", "customerId", "paymentDate" DESC);
  `, { transaction });

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_payment_allocations (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "customerPaymentId" UUID NOT NULL REFERENCES customer_payments(id) ON DELETE CASCADE,
      "invoiceId" UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
      "allocatedAmount" NUMERIC(12, 2) NOT NULL,
      "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_customer_alloc_payment"
    ON customer_payment_allocations ("customerPaymentId");
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_customer_alloc_invoice"
    ON customer_payment_allocations ("invoiceId");
  `, { transaction });

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_payment_sequences (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "prefix" VARCHAR(50) NOT NULL DEFAULT 'CPAY',
      "lastNumber" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT "customer_payment_sequences_userId_prefix_uq" UNIQUE ("userId", "prefix")
    );
  `, { transaction });

  // 8. Financial audit & opening balance adjustment logs
  console.log('Creating financial_audit_logs table...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS financial_audit_logs (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "entityType" VARCHAR(30) NOT NULL,
      "entityId" UUID NOT NULL,
      "actionType" VARCHAR(50) NOT NULL,
      "amountDelta" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "previousValue" NUMERIC(12, 2),
      "newValue" NUMERIC(12, 2),
      "referenceNumber" VARCHAR(100),
      "reason" TEXT NOT NULL,
      "performedById" UUID,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_financial_audit_user_entity"
    ON financial_audit_logs ("userId", "entityType", "entityId", "createdAt" DESC);
  `, { transaction });
};

export const down = async (sequelize, transaction) => {
  await sequelize.query(`DROP TABLE IF EXISTS financial_audit_logs;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS customer_payment_allocations;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS customer_payments;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS customer_payment_sequences;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS supplier_payment_allocations;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS supplier_payments;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS supplier_payment_sequences;`, { transaction });
  await sequelize.query(`DROP TABLE IF EXISTS suppliers;`, { transaction });
};
