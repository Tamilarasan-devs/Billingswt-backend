export function productionOrigins(env = process.env) {
  if (env.NODE_ENV !== 'production') return true;
  const origins = (env.FRONTEND_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origins.length || origins.some(value => {
    try {
      const url = new URL(value);
      return url.protocol !== 'https:' || url.origin !== value;
    } catch {
      return true;
    }
  })) {
    throw new Error('Set FRONTEND_ORIGINS to comma-separated HTTPS origins without trailing slashes.');
  }
  return origins;
}

export function validateStartup(env = process.env) {
  if (!env.JWT_SECRET?.trim()) throw new Error('JWT_SECRET is required.');
  if (env.NODE_ENV === 'production') {
    if (env.JWT_SECRET.trim().length < 32 || env.JWT_SECRET.startsWith('your_')) {
      throw new Error('Set a random JWT_SECRET of at least 32 characters.');
    }
    productionOrigins(env);
    if (!env.DATABASE_URL && ![env.DB_HOST, env.DB_USER, env.DB_NAME, env.DB_PASSWORD].every(Boolean)) {
      throw new Error('Production database configuration is incomplete.');
    }
  }
  if (env.ROTATE_LEGACY_ADMIN === 'true' && !env.ADMIN_PASSWORD) {
    throw new Error('Legacy admin rotation requires explicit administrator credentials.');
  }
  if (env.ADMIN_PASSWORD && (!env.ADMIN_EMAIL?.trim() || env.ADMIN_PASSWORD.trim().length < 16 ||
      Buffer.byteLength(env.ADMIN_PASSWORD) > 72)) {
    throw new Error('Admin setup requires ADMIN_EMAIL and a password of at least 16 characters and at most 72 bytes.');
  }
}
