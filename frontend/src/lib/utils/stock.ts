export function marginPercent(purchasePrice: number, sellingPrice: number): number {
  if (purchasePrice <= 0) return 0;
  return ((sellingPrice - purchasePrice) / purchasePrice) * 100;
}

export function stockStatus(quantity: number, minStock: number): 'ok' | 'low' | 'out' {
  if (quantity <= 0) return 'out';
  if (quantity <= minStock) return 'low';
  return 'ok';
}

export function expiryStatus(expiryDate: Date): 'expired' | 'soon' | 'warning' | 'ok' {
  const now = new Date();
  const diff = expiryDate.getTime() - now.getTime();
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  if (days < 0) return 'expired';
  if (days <= 30) return 'soon';
  if (days <= 90) return 'warning';
  return 'ok';
}
