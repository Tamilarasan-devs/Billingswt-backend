/**
 * Exact Financial Arithmetic Helpers using integer minor units (paise = 1/100 INR)
 * Prevents floating-point rounding drift in ledgers, allocations, and balances.
 */

export const toPaise = (amount) => {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100);
};

export const fromPaise = (paise) => {
  return Number((Math.round(paise) / 100).toFixed(2));
};

export const roundMoney = (amount) => {
  return fromPaise(toPaise(amount));
};

export const addMoney = (...amounts) => {
  const sumPaise = amounts.reduce((acc, a) => acc + toPaise(a), 0);
  return fromPaise(sumPaise);
};

export const subtractMoney = (a, b) => {
  return fromPaise(toPaise(a) - toPaise(b));
};

export const compareMoney = (a, b) => {
  return toPaise(a) - toPaise(b);
};
