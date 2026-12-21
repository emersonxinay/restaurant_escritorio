export type CurrencyCode = 'CLP' | 'PEN';

const CURRENCY_KEY = 'hazuki_currency';

export function getSavedCurrency(): CurrencyCode {
  try {
    const val = localStorage.getItem(CURRENCY_KEY);
    if (val === 'PEN' || val === 'CLP') return val;
  } catch {
    // ignore
  }
  return 'CLP';
}

export function saveCurrency(code: CurrencyCode): void {
  localStorage.setItem(CURRENCY_KEY, code);
}

export function getCurrencySymbol(code?: CurrencyCode): string {
  return (code || getSavedCurrency()) === 'PEN' ? 'S/' : '$';
}

export function formatMoney(amount: number | string, code?: CurrencyCode): string {
  const curr = code || getSavedCurrency();
  const num = Number(amount || 0);
  if (curr === 'PEN') {
    return `S/ ${num.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${Math.round(num).toLocaleString('es-CL')}`;
}
