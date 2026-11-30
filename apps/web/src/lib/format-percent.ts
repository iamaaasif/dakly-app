const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// A ratio such as 0.8045 reads as "80.45%".
export function formatPercent(ratio: number): string {
  return percent.format(ratio);
}
