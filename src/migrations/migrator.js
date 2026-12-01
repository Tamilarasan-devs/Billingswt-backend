import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { sequelize } from '../config/database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const runMigrations = async () => {
  console.log('Checking database migrations...');
  
  // Create schema_migrations table if not exists
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `);

  // Get applied migrations
  const [appliedRows] = await sequelize.query('SELECT version FROM schema_migrations');
  const appliedVersions = new Set(appliedRows.map(r => r.version));

  // Find all migration files in this directory
  const files = fs.readdirSync(__dirname)
    .filter(f => f.endsWith('.js') && f !== 'migrator.js')
    .sort();

  for (const file of files) {
    const version = path.basename(file, '.js');
    if (!appliedVersions.has(version)) {
      console.log(`Applying migration: ${file}...`);
      const migrationPath = path.join(__dirname, file);
      const migration = await import(`file://${migrationPath}`);
      
      const transaction = await sequelize.transaction();
      try {
        if (typeof migration.up === 'function') {
          await migration.up(sequelize, transaction);
        }
        await sequelize.query(
          'INSERT INTO schema_migrations (version, applied_at) VALUES (:version, NOW())',
          { replacements: { version }, transaction }
        );
        await transaction.commit();
        console.log(`Migration ${file} applied successfully.`);
      } catch (err) {
        await transaction.rollback();
        console.error(`Failed to apply migration ${file}:`, err);
        throw err;
      }
    }
  }

  console.log('All database migrations are up to date.');
};
