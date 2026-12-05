const percent = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 });

export function formatPercent(ratio: number): string {
  return percent.format(ratio);
}
