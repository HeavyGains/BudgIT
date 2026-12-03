/**
 * What AI calls cost. Kept in millionths of a dollar so a call costing a
 * fraction of a cent still adds up exactly on the cost meter.
 */

/** List prices per million tokens, in dollars (prompts under 100K tokens). */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
};

/** Cost of one call, rounded up so it never reads as free. An unknown model is priced as Opus, the safe side. */
export function costMicros(model: string, inputTokens: number, outputTokens: number): number {
  const price = PRICES[model] ?? PRICES["claude-opus-5-5"];
  return Math.ceil(inputTokens * price.input + outputTokens * price.output);
}

/** "$0.0008", "$0.03", "$1.20": small amounts keep enough digits to see them. */
export function formatMicros(micros: number): string {
  if (micros === 0) return "$0.00";
  const dollars = micros / 1_000_000;
  return dollars < 0.01 ? `$${dollars.toFixed(4)}` : `$${dollars.toFixed(2)}`;
}
