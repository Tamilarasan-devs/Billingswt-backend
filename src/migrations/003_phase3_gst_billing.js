export const up = async (sequelize, transaction) => {
  console.log('Running Phase 3 GST Billing migrations...');

  // 1. Business Profiles GST fields
  console.log('Adding GST configuration columns to business_profiles...');
  await sequelize.query(`
    ALTER TABLE business_profiles 
    ADD COLUMN IF NOT EXISTS "gstRegistrationType" VARCHAR(50) DEFAULT 'UNREGISTERED',
    ADD COLUMN IF NOT EXISTS "state" VARCHAR(100) DEFAULT 'Karnataka',
    ADD COLUMN IF NOT EXISTS "stateCode" VARCHAR(10) DEFAULT '29',
    ADD COLUMN IF NOT EXISTS "isGstEnabled" BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS "gstInvoicePrefix" VARCHAR(50) DEFAULT 'GST',
    ADD COLUMN IF NOT EXISTS "defaultTaxRate" NUMERIC(5, 2) DEFAULT 0.00;
  `, { transaction });

  // 2. Product GST fields
  console.log('Adding HSN and GST rate columns to products...');
  await sequelize.query(`
    ALTER TABLE products 
    ADD COLUMN IF NOT EXISTS "hsnCode" VARCHAR(50),
    ADD COLUMN IF NOT EXISTS "gstRate" NUMERIC(5, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "taxInclusive" BOOLEAN DEFAULT TRUE;
  `, { transaction });

  // 3. Invoices GST fields & tax snapshot
  console.log('Adding GST tax fields and taxCalculationSnapshot to invoices...');
  await sequelize.query(`
    ALTER TABLE invoices 
    ADD COLUMN IF NOT EXISTS "isGstInvoice" BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS "placeOfSupply" VARCHAR(100) DEFAULT '',
    ADD COLUMN IF NOT EXISTS "sellerGstinSnapshot" VARCHAR(50),
    ADD COLUMN IF NOT EXISTS "buyerGstinSnapshot" VARCHAR(50),
    ADD COLUMN IF NOT EXISTS "taxableAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "cgstAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "sgstAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "igstAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "totalTaxAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "taxCalculationSnapshot" JSONB,
    ADD COLUMN IF NOT EXISTS "status" VARCHAR(50) DEFAULT 'ACTIVE';
  `, { transaction });

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS "idx_invoices_status" ON invoices("status");
    CREATE INDEX IF NOT EXISTS "idx_invoices_gst" ON invoices("userId", "isGstInvoice");
  `, { transaction });

  // 4. Invoice Items GST rate & amount breakdown
  console.log('Adding item-level GST tax breakdown to invoice_items...');
  await sequelize.query(`
    ALTER TABLE invoice_items 
    ADD COLUMN IF NOT EXISTS "hsnCode" VARCHAR(50),
    ADD COLUMN IF NOT EXISTS "gstRate" NUMERIC(5, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "taxableAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "cgstRate" NUMERIC(5, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "cgstAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "sgstRate" NUMERIC(5, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "sgstAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "igstRate" NUMERIC(5, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "igstAmount" NUMERIC(12, 2) DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "taxInclusive" BOOLEAN DEFAULT TRUE;
  `, { transaction });

  // 5. Credit Notes & Credit Note Sequences for Returns and Tax Reversals
  console.log('Creating credit_notes, credit_note_items, and credit_note_sequences tables...');
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS credit_notes (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "invoiceId" UUID REFERENCES invoices(id) ON DELETE SET NULL,
      "creditNoteNumber" VARCHAR(50) NOT NULL,
      "creditNoteDate" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "customerId" UUID REFERENCES customers(id) ON DELETE SET NULL,
      "customerName" VARCHAR(255) NOT NULL,
      "customerMobile" VARCHAR(50),
      "reason" TEXT NOT NULL,
      "taxableAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "cgstAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "sgstAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "igstAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "totalTaxAmount" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "grandTotal" NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
      "status" VARCHAR(50) NOT NULL DEFAULT 'ISSUED',
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT "credit_notes_userId_number_uq" UNIQUE ("userId", "creditNoteNumber")
    );

    CREATE TABLE IF NOT EXISTS credit_note_items (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "creditNoteId" UUID NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
      "productId" UUID NOT NULL REFERENCES products(id),
      "quantity" NUMERIC(10, 2) NOT NULL,
      "unitPrice" NUMERIC(10, 2) NOT NULL,
      "hsnCode" VARCHAR(50),
      "gstRate" NUMERIC(5, 2) DEFAULT 0.00,
      "taxableAmount" NUMERIC(12, 2) DEFAULT 0.00,
      "cgstAmount" NUMERIC(12, 2) DEFAULT 0.00,
      "sgstAmount" NUMERIC(12, 2) DEFAULT 0.00,
      "igstAmount" NUMERIC(12, 2) DEFAULT 0.00,
      "totalAmount" NUMERIC(12, 2) NOT NULL,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS credit_note_sequences (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "prefix" VARCHAR(50) NOT NULL DEFAULT 'CN',
      "lastNumber" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT "credit_note_sequences_userId_prefix_uq" UNIQUE ("userId", "prefix")
    );

    CREATE INDEX IF NOT EXISTS "idx_credit_notes_user_date" ON credit_notes("userId", "creditNoteDate" DESC);
  `, { transaction });

  console.log('Phase 3 GST Billing migrations completed successfully.');
};

export const down = async (sequelize, transaction) => {
  // Safe rollback
};
