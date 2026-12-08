/**
 * Conversions between decimal strings and fixed-point BigInts for a scale
 * that is a power of ten (the circuits use 10^6).
 */

function decimalsOf(scale) {
  const digits = scale.toString();
  if (!/^10*$/.test(digits)) throw new Error(`scale ${scale} is not a power of ten`);
  return digits.length - 1;
}

/** "0.85" -> 850000n for scale 10^6. Rejects values with more precision than the scale. */
export function parseFixed(value, scale) {
  const text = String(value).trim();
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) throw new Error(`"${text}" is not a non-negative decimal number`);
  const decimals = decimalsOf(scale);
  const [, whole, fraction = ''] = match;
  if (fraction.length > decimals && /[1-9]/.test(fraction.slice(decimals))) {
    throw new Error(`"${text}" has more than ${decimals} decimal places`);
  }
  return BigInt(whole) * scale + BigInt(fraction.slice(0, decimals).padEnd(decimals, '0') || '0');
}

/** 850000n -> "0.850000" for scale 10^6. */
export function formatFixed(value, scale) {
  const decimals = decimalsOf(scale);
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(decimals, '0');
  return decimals === 0 ? whole.toString() : `${whole}.${fraction}`;
}
