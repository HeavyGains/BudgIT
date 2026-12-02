/**
 * Money is stored as whole cents (integers) so sums are exact.
 * These helpers turn what you type into cents and cents back into text.
 */

/** "1,234.5" or "$-300" -> cents. Returns null when it is not a number. */
export function parseCents(input: string): number | null {
  const text = input.trim().replace(/[$,\s]/g, "");
  const match = /^(-)?(\d*)(?:\.(\d{0,2}))?$/.exec(text);
  if (!match || (match[2] === "" && !match[3])) return null;
  const whole = Number(match[2] || "0");
  const frac = Number((match[3] ?? "").padEnd(2, "0"));
  const cents = whole * 100 + frac;
  return match[1] && cents !== 0 ? -cents : cents;
}

/** 123456 -> "$1,234.56", -5000 -> "-$50.00". */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const rest = String(abs % 100).padStart(2, "0");
  return `${cents < 0 ? "-" : ""}$${dollars}.${rest}`;
}
