import 'dotenv/config';
import { Sequelize } from 'sequelize';

const production = process.env.NODE_ENV === 'production';
const ssl = { require: true, rejectUnauthorized: true };
const options = { dialect: 'postgres', logging: false };

function databaseUrl(value) {
  if (!production) return value;
  const url = new URL(value);
  // Connection-string SSL parameters can override the driver's verification settings.
  for (const key of ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  return url.href;
}

export const sequelize = process.env.DATABASE_URL
  ? new Sequelize(databaseUrl(process.env.DATABASE_URL), {
      ...options,
      dialectOptions: { ssl: production ? ssl : { require: true, rejectUnauthorized: false } },
    })
  : new Sequelize(process.env.DB_NAME, process.env.DB_USER, process.env.DB_PASSWORD, {
      ...options,
      host: process.env.DB_HOST,
      port: process.env.DB_PORT || 5432,
      dialectOptions: production ? { ssl } : {},
    });

export const connectDB = async () => {
  await sequelize.authenticate();
  console.log('Database connection established successfully.');
};
