import fs from 'node:fs';
import { sequelize } from '../config/database.js';

const directory = new URL('./', import.meta.url);

export const runMigrations = async () => {
  const files = fs.readdirSync(directory).filter(file => /^\d+_.*\.js$/.test(file)).sort();

  // Serialize startup across replicas. PostgreSQL releases the lock on rollback too.
  await sequelize.transaction(async transaction => {
    await sequelize.query('SELECT pg_advisory_xact_lock(78453109)', { transaction });
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `, { transaction });
    const [rows] = await sequelize.query('SELECT version FROM schema_migrations', { transaction });
    const applied = new Set(rows.map(row => row.version));

    for (const file of files) {
      const version = file.slice(0, -3);
      if (applied.has(version)) continue;
      console.log(`Applying migration: ${file}`);
      const migration = await import(new URL(file, directory).href);
      await migration.up(sequelize, transaction);
      await sequelize.query('INSERT INTO schema_migrations (version) VALUES (:version)', {
        replacements: { version }, transaction,
      });
    }
  });
  console.log('All database migrations are up to date.');
};
