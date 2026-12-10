export const up = async (sequelize, transaction) => {
  console.log('Adding batchNumber and expiryDate columns to products...');

  await sequelize.query(`
    ALTER TABLE products
      ADD COLUMN IF NOT EXISTS "batchNumber" VARCHAR(100) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS "expiryDate" DATE DEFAULT NULL;
  `, { transaction });

  console.log('Product batchNumber and expiryDate migration completed successfully.');
};

export const down = async (sequelize, transaction) => {
  await sequelize.query(`
    ALTER TABLE products
      DROP COLUMN IF EXISTS "batchNumber",
      DROP COLUMN IF EXISTS "expiryDate";
  `, { transaction });
};
