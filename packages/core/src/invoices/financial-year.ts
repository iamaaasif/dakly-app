const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

// Dakly's financial year runs July to June in Dhaka time (PAY-R17): 2026-27 starts on 1 July 2026.
export function financialYearOf(instant: Date): string {
  const dhaka = new Date(instant.getTime() + DHAKA_OFFSET_MS);
  const year = dhaka.getUTCFullYear();
  const start = dhaka.getUTCMonth() >= 6 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function invoiceNumber(financialYear: string, sequence: number): string {
  return `DK-${financialYear}-${String(sequence).padStart(6, '0')}`;
}
