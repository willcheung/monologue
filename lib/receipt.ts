// Validate at ingestion, and apply the same rules to older, already stored reports.
export const currencyCode = /^[a-z]{3}$/i;

export function formatAmount(value: number, currency: string | null) {
  const code = currency?.trim();
  if (!code || !currencyCode.test(code)) return new Intl.NumberFormat("en-US", { maximumFractionDigits: 20 }).format(value);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(value);
}

export function isReceiptLink(value: unknown): value is string {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}
