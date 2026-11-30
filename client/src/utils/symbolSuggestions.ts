import { fetchEtfs, fetchTickers } from "../api";

export interface SymbolSuggestion {
  symbol: string;
  name: string;
}

/**
 * Every tracked ticker and ETF, sorted by symbol, for a search box's
 * suggestions. Suggestions are a convenience, so a failure fetching either
 * list is ignored — the server still validates whatever is typed.
 */
export async function loadSymbolSuggestions(): Promise<SymbolSuggestion[]> {
  const [tickers, etfs] = await Promise.allSettled([fetchTickers(), fetchEtfs()]);
  const all = new Map<string, string>();
  if (tickers.status === "fulfilled") for (const t of tickers.value) all.set(t.symbol, t.name);
  if (etfs.status === "fulfilled") for (const e of etfs.value.etfs) if (!all.has(e.symbol)) all.set(e.symbol, e.name);
  return [...all].map(([symbol, name]) => ({ symbol, name })).sort((a, b) => a.symbol.localeCompare(b.symbol));
}
