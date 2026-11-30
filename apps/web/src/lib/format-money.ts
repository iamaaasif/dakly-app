import { formatMoney, storeCurrency } from '@dakly/contracts/money';

export function formatWholeTaka(amountPoisha: bigint): string {
  const halfTaka = amountPoisha < 0n ? -50n : 50n;
  return formatMoney(((amountPoisha + halfTaka) / 100n) * 100n);
}

export function takaInputFromPoisha(value: number | null) {
  if (value === null) return '';
  const amount = BigInt(value);
  return `${amount / 100n}.${(amount % 100n).toString().padStart(2, '0')}`;
}

export function formatCompactTaka(amountPoisha: bigint): string {
  const taka = Number(amountPoisha / 100n);
  const { symbol } = storeCurrency;
  if (taka >= 10_000_000) return `${symbol}${(taka / 10_000_000).toFixed(1)}Cr`;
  if (taka >= 100_000) return `${symbol}${(taka / 100_000).toFixed(1)}L`;
  if (taka >= 1_000) return `${symbol}${(taka / 1_000).toFixed(1)}K`;
  return `${symbol}${taka}`;
}

// Grid cells and review lines show Taka without the symbol, as the column header already says Taka.
export function formatTakaNumber(amountPoisha: number): string {
  return formatMoney(amountPoisha).replace(storeCurrency.symbol, '');
}
