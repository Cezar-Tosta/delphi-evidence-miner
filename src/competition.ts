/**
 * Reads the competition's market list from competition.delphi.fyi/markets.
 *
 * The page streams its data as React Server Component "flight" chunks
 * (`self.__next_f.push([1, "<json string>"])`). Joining the chunks gives a text
 * that contains `{"markets":[...]}` with everything the planner needs: odds,
 * evidence cutoff, remaining pots and the resolution criteria.
 */

export const COMPETITION_MARKETS_URL = "https://competition.delphi.fyi/markets";

export type Direction = "yes" | "no";

export interface CompetitionMarket {
  address: string;
  question: string;
  delphiUrl: string;
  category: string;
  marketTier: string;
  wave: number;
  status: string;
  odds: { yes: number; no: number };
  closesAt: string;
  evidenceCutoffAt: string;
  pots: { judgement: string; settlement: string };
  evidenceOpen: boolean;
  potsRemaining: { judgement: string; settlement: string };
  listedAt: string;
  resolutionCriteria: string;
  dataSources: string[];
  settled: unknown;
}

export interface RankedMarket {
  market: CompetitionMarket;
  hoursToCutoff: number;
  /** Rough expected value in USDC of one strong first submission. */
  score: number;
}

const FLIGHT_CHUNK = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;

export function parseCompetitionHtml(html: string): CompetitionMarket[] {
  let flight = "";
  for (const match of html.matchAll(FLIGHT_CHUNK)) {
    const literal = match[1];
    if (literal !== undefined) flight += JSON.parse(literal) as string;
  }
  const start = flight.indexOf('{"markets":[');
  if (start < 0)
    throw new Error("competition page: market list not found (page layout may have changed)");
  const json = sliceBalancedObject(flight, start);
  const payload = JSON.parse(json) as { markets: CompetitionMarket[] };
  const rows = textRows(flight);
  for (const market of payload.markets) {
    const ref = /^\$([0-9a-f]+)$/.exec(market.resolutionCriteria)?.[1];
    const text = ref === undefined ? undefined : rows.get(ref);
    if (text !== undefined) market.resolutionCriteria = text;
  }
  return payload.markets;
}

/**
 * Long strings are streamed as text rows ("1d:T<hex byte length>,<text>"), referenced
 * elsewhere as "$1d". A row ends after its byte length, often with the next row right after
 * and no newline, so rows are read one after another rather than matched by pattern alone.
 */
function textRows(flight: string): Map<string, string> {
  const rows = new Map<string, string>();
  const header = /([0-9a-f]+):T([0-9a-f]+),/g;
  for (let match = header.exec(flight); match !== null; match = header.exec(flight)) {
    const [, id, hexLength] = match;
    if (id === undefined || hexLength === undefined) continue;
    const from = match.index + match[0].length;
    const bytes = new TextEncoder().encode(flight.slice(from, from + Number.parseInt(hexLength, 16)));
    const text = new TextDecoder().decode(bytes.slice(0, Number.parseInt(hexLength, 16)));
    rows.set(id, text);
    header.lastIndex = from + text.length;
  }
  return rows;
}

/** Returns the JSON object that starts at `start`, honouring strings and escapes. */
function sliceBalancedObject(text: string, start: number): string {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") depth++;
    else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  throw new Error("competition page: market list is truncated");
}

export async function fetchCompetitionMarkets(
  fetchFn: typeof fetch = fetch,
): Promise<CompetitionMarket[]> {
  const res = await fetchFn(COMPETITION_MARKETS_URL, {
    headers: { "user-agent": "delphi-evidence-miner" },
  });
  if (!res.ok) throw new Error(`competition page: HTTP ${res.status}`);
  return parseCompetitionHtml(await res.text());
}

const usdc = (baseUnits: string): number => Number(baseUnits) / 1e6;

/**
 * Keeps the markets that accept evidence now and orders them by cutoff.
 *
 * Score = half the remaining judgement pot (the most one submission can take)
 * + the settlement pot weighted by the forecaster's uncertainty 4p(1-p),
 * which peaks at 50% odds.
 */
export function rankMarkets(markets: CompetitionMarket[], now: Date = new Date()): RankedMarket[] {
  const ranked: RankedMarket[] = [];
  for (const market of markets) {
    const hoursToCutoff = (Date.parse(market.evidenceCutoffAt) - now.getTime()) / 3_600_000;
    if (!market.evidenceOpen || market.status !== "open" || hoursToCutoff <= 0) continue;
    const p = market.odds.yes;
    const score =
      usdc(market.potsRemaining.judgement) / 2 +
      usdc(market.potsRemaining.settlement) * 4 * p * (1 - p);
    ranked.push({ market, hoursToCutoff, score });
  }
  ranked.sort((a, b) => a.hoursToCutoff - b.hoursToCutoff);
  return ranked;
}

export function findMarket(
  markets: CompetitionMarket[],
  prefix: string,
): CompetitionMarket | undefined {
  const needle = prefix.toLowerCase();
  const hits = markets.filter((m) => m.address.toLowerCase().startsWith(needle));
  if (hits.length > 1)
    throw new Error(`address prefix "${prefix}" is ambiguous (${hits.length} markets)`);
  return hits[0];
}
