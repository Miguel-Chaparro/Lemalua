/**
 * Formatea un valor numérico a Pesos Colombianos (COP).
 * En Colombia se usa punto (.) para miles y sin decimales para precios enteros.
 * Ejemplo: 4900000.00 -> "$4.900.000"
 *
 * @param {number|string|null|undefined} value
 * @returns {string}
 */
export function formatCOP(value) {
  const numericValue = Number(value);
  if (value === null || value === undefined || Number.isNaN(numericValue)) {
    return '$0';
  }
  return `$${Math.round(numericValue).toLocaleString('es-CO', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

/** Monto mínimo en COP para envío gratis */
export const FREE_SHIPPING_THRESHOLD = 100000;

/** Costo de envío estándar en COP */
export const SHIPPING_COST = 12000;
