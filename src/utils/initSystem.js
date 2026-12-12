import bcrypt from 'bcrypt';
import { User, sequelize } from '../models/index.js';
import { runMigrations } from '../migrations/migrator.js';

export async function initializeAdmin(env = process.env) {
  const email = env.ADMIN_EMAIL?.trim();
  if (!env.ADMIN_PASSWORD && env.NODE_ENV !== 'production') return;

  await sequelize.transaction(async transaction => {
    await sequelize.query('SELECT pg_advisory_xact_lock(78453110)', { transaction });
    const admins = await User.scope('withPassword').findAll({
      where: { role: 'SUPER_ADMIN' }, transaction,
    });

    // Check the retired seed password only to reject it. Never grant access with it.
    for (const admin of admins) {
      if (await bcrypt.compare('Admin@123', admin.password)) {
        if (env.ROTATE_LEGACY_ADMIN !== 'true' || !env.ADMIN_PASSWORD || email !== admin.email) {
          throw new Error('Rotate the legacy administrator password before startup.');
        }
        // Only the original seed credential can be replaced through this one-time path.
        await admin.update({ password: await bcrypt.hash(env.ADMIN_PASSWORD, 12) }, { transaction });
      }
    }
    if (admins.length) return;
    if (!email || !env.ADMIN_PASSWORD) {
      throw new Error('No administrator exists. Set ADMIN_EMAIL and ADMIN_PASSWORD for initial setup.');
    }
    if (await User.findOne({ where: { email }, transaction })) {
      throw new Error('Admin email belongs to an existing account. Choose an unused email.');
    }
    await User.create({
      fullName: 'Super Admin',
      email,
      mobileNumber: env.ADMIN_MOBILE || '+1000000000',
      password: await bcrypt.hash(env.ADMIN_PASSWORD, 12),
      role: 'SUPER_ADMIN',
    }, { transaction });
  });
}

export async function initializeSystem() {
  await runMigrations();
  await initializeAdmin();
}
