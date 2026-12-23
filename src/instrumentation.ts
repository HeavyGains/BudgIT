/**
 * Runs once when the server starts. BudgIT is always on, so an hourly check
 * saves each month's forecast on the 1st even if nobody opens the app.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startMonthlyForecast } = await import("./lib/monthly-forecast");
  startMonthlyForecast();
}
