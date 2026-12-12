import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { validateStartup, productionOrigins } from '../src/config/production.js';
import { initializeAdmin, initializeSystem } from '../src/utils/initSystem.js';
import { sequelize, User } from '../src/models/index.js';
import { runMigrations } from '../src/migrations/migrator.js';
import bcrypt from 'bcrypt';

const production = {
  NODE_ENV: 'production', JWT_SECRET: randomBytes(32).toString('hex'),
  FRONTEND_ORIGINS: 'https://billing.example.com', DATABASE_URL: 'postgres://example.invalid/db',
};

test('production validates secrets, origin list, database and optional bootstrap', () => {
  validateStartup(production);
  assert.deepEqual(productionOrigins(production), ['https://billing.example.com']);
  for (const overrides of [
    { JWT_SECRET: 'short' }, { FRONTEND_ORIGINS: '*' }, { FRONTEND_ORIGINS: 'http://example.com' },
    { DATABASE_URL: '' }, { ADMIN_PASSWORD: 'short', ADMIN_EMAIL: 'admin@example.com' },
    { ADMIN_PASSWORD: randomBytes(20).toString('hex') },
  ]) assert.throws(() => validateStartup({ ...production, ...overrides }));
});

test('migration lock and version tracking use the same transaction', async t => {
  const tx = {};
  const queries = [];
  t.mock.method(sequelize, 'transaction', async fn => fn(tx));
  t.mock.method(sequelize, 'query', async (sql, options) => {
    assert.equal(options.transaction, tx);
    queries.push(sql);
    return [[]];
  });
  await runMigrations();
  assert.match(queries[0], /pg_advisory_xact_lock/);
  assert.ok(queries.some(sql => sql.includes('ADD COLUMN IF NOT EXISTS unit')));
  assert.equal(queries.filter(sql => sql.includes('INSERT INTO schema_migrations')).length, 7);
});

test('migration errors propagate out of startup', async t => {
  t.mock.method(sequelize, 'transaction', async () => { throw new Error('migration failed'); });
  await assert.rejects(initializeSystem(), /migration failed/);
});

test('bootstrap never promotes an existing user or creates a default admin', async t => {
  t.mock.method(sequelize, 'transaction', async fn => fn({}));
  t.mock.method(sequelize, 'query', async () => []);
  t.mock.method(User, 'scope', () => ({ findAll: async () => [] }));
  t.mock.method(User, 'findOne', async () => ({ role: 'USER' }));
  const create = t.mock.method(User, 'create', async () => {});
  await assert.rejects(initializeAdmin(production), /No administrator/);
  await assert.rejects(initializeAdmin({ ...production, ADMIN_EMAIL: 'used@example.com',
    ADMIN_PASSWORD: randomBytes(16).toString('hex') }), /existing account/);
  assert.equal(create.mock.callCount(), 0);
});

test('production blocks a legacy seed password', async t => {
  t.mock.method(sequelize, 'transaction', async fn => fn({}));
  t.mock.method(sequelize, 'query', async () => []);
  const password = await bcrypt.hash('Admin@123', 4);
  t.mock.method(User, 'scope', () => ({ findAll: async () => [{ password }] }));
  await assert.rejects(initializeAdmin(production), /Rotate/);
});

test('legacy password replacement requires an explicit matching email and preserves custom passwords', async t => {
  t.mock.method(sequelize, 'transaction', async fn => fn({}));
  t.mock.method(sequelize, 'query', async () => []);
  let changes = 0;
  const admin = {
    email: 'owner@example.com',
    password: await bcrypt.hash('Admin@123', 4),
    async update(values) { changes++; this.password = values.password; },
  };
  t.mock.method(User, 'scope', () => ({ findAll: async () => [admin] }));
  const env = { ...production, ROTATE_LEGACY_ADMIN: 'true', ADMIN_EMAIL: admin.email,
    ADMIN_PASSWORD: randomBytes(24).toString('hex') };
  validateStartup(env);
  await assert.rejects(initializeAdmin({ ...env, ADMIN_EMAIL: 'other@example.com' }), /Rotate/);
  await initializeAdmin(env);
  assert.ok(await bcrypt.compare(env.ADMIN_PASSWORD, admin.password));
  await initializeAdmin(env);
  assert.equal(changes, 1);
});
