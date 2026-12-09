import { describe, expect, it } from "vitest";
import {
  findMarket,
  parseCompetitionHtml,
  rankMarkets,
  type CompetitionMarket,
} from "./competition.ts";

const market = (over: Partial<CompetitionMarket> = {}): CompetitionMarket => ({
  address: "0x1111111111111111111111111111111111111111",
  question: "Will X happen?",
  delphiUrl: "https://delphi.fyi/market/x",
  category: "votes_government",
  marketTier: "A",
  wave: 1,
  status: "open",
  odds: { yes: 0.5, no: 0.5 },
  closesAt: "2026-12-10T00:00:00.000Z",
  evidenceCutoffAt: "2026-12-09T00:00:00.000Z",
  pots: { judgement: "20000000", settlement: "30000000" },
  evidenceOpen: true,
  potsRemaining: { judgement: "20000000", settlement: "30000000" },
  listedAt: "2026-12-01T00:00:00.000Z",
  resolutionCriteria: "Resolution criteria: ...",
  dataSources: ["https://example.org"],
  settled: null,
  ...over,
});

/** Wraps a payload the way the Next.js page streams it: a JSON string pushed to self.__next_f. */
const page = (payload: unknown): string => {
  const flight = `1:["$","$L17",null,${JSON.stringify(payload)}]\n`;
  const half = Math.floor(flight.length / 2);
  const push = (s: string) => `<script>self.__next_f.push([1,${JSON.stringify(s)}])</script>`;
  return `<html><body>${push(flight.slice(0, half))}${push(flight.slice(half))}</body></html>`;
};

describe("parseCompetitionHtml", () => {
  it("resolves criteria the page streams as a separate text row", () => {
    const text = "Resolution criteria: \"Sí\" wins — ünïcode";
    const bytes = new TextEncoder().encode(text).length.toString(16);
    const second = "Second market's criteria";
    const markets = [market({ resolutionCriteria: "$1d" }), market({ resolutionCriteria: "$1e" })];
    // Rows follow each other with no newline between them.
    const flight = `1:${JSON.stringify({ markets })}\n1d:T${bytes},${text}1e:T${second.length.toString(16)},${second}2:null\n`;
    const html = `<script>self.__next_f.push([1,${JSON.stringify(flight)}])</script>`;
    const parsed = parseCompetitionHtml(html);
    expect(parsed[0]?.resolutionCriteria).toBe(text);
    expect(parsed[1]?.resolutionCriteria).toBe(second);
  });


  it("extracts markets split across several flight chunks", () => {
    const a = market();
    const b = market({
      address: "0x2222222222222222222222222222222222222222",
      question: 'Quote "inside" [brackets]',
    });
    const parsed = parseCompetitionHtml(page({ markets: [a, b] }));
    expect(parsed).toHaveLength(2);
    expect(parsed[1]?.question).toBe('Quote "inside" [brackets]');
  });

  it("throws when the page has no market list", () => {
    expect(() => parseCompetitionHtml("<html></html>")).toThrow(/market list/);
  });
});

describe("rankMarkets", () => {
  const now = new Date("2026-12-08T12:00:00.000Z");

  it("drops closed, past-cutoff and settled markets", () => {
    const ranked = rankMarkets(
      [
        market({ evidenceOpen: false }),
        market({ evidenceCutoffAt: "2026-12-08T11:00:00.000Z" }),
        market({ status: "settled" }),
        market({ address: "0x3333333333333333333333333333333333333333" }),
      ],
      now,
    );
    expect(ranked.map((r) => r.market.address)).toEqual([
      "0x3333333333333333333333333333333333333333",
    ]);
  });

  it("orders by cutoff and scores untouched, uncertain pots higher", () => {
    const late = market({
      address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      evidenceCutoffAt: "2026-12-09T20:00:00.000Z",
    });
    const early = market({
      address: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      odds: { yes: 0.9, no: 0.1 },
      potsRemaining: { judgement: "5000000", settlement: "30000000" },
    });
    const ranked = rankMarkets([late, early], now);
    expect(ranked[0]?.market.address).toBe(early.address);
    expect(ranked[0]?.hoursToCutoff).toBe(12);
    expect(ranked[1]?.score).toBeGreaterThan(ranked[0]?.score ?? Infinity);
  });
});

describe("findMarket", () => {
  const list = [market(), market({ address: "0xabcdef0000000000000000000000000000000000" })];

  it("matches an address prefix case-insensitively", () => {
    expect(findMarket(list, "0xABCDEF")?.address).toBe(
      "0xabcdef0000000000000000000000000000000000",
    );
  });

  it("refuses an ambiguous prefix", () => {
    expect(() => findMarket(list, "0x")).toThrow(/ambiguous/);
  });
});
