export const up = async (sequelize, transaction) => {
  // Legacy rows have no trustworthy sale-time unit.
  await sequelize.query(`
    ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS unit VARCHAR(255);
    ALTER TABLE invoices ALTER COLUMN "totalQuantity" DROP NOT NULL;
  `, { transaction });
};

export const down = async (sequelize, transaction) => {
  // PostgreSQL rejects rollback if mixed sales exist, preserving their history.
  await sequelize.query(`
    ALTER TABLE invoices ALTER COLUMN "totalQuantity" SET NOT NULL;
    ALTER TABLE invoice_items DROP COLUMN IF EXISTS unit;
  `, { transaction });
};
