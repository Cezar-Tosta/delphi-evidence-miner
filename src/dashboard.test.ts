import { describe, expect, it } from "vitest";
import type { CompetitionMarket } from "./competition.ts";
import {
  buildAgenda,
  escapeHtml,
  formatLocal,
  renderDashboard,
  summarize,
  type DashboardInput,
} from "./dashboard.ts";

const market = (address: string, over: Partial<CompetitionMarket> = {}): CompetitionMarket => ({
  address,
  question: `Question for ${address}?`,
  delphiUrl: "https://delphi.fyi/market/x",
  category: "votes_government",
  marketTier: "A",
  wave: 1,
  status: "open",
  odds: { yes: 0.5, no: 0.5 },
  closesAt: "2026-12-10T00:00:00.000Z",
  evidenceCutoffAt: "2026-12-09T12:00:00.000Z",
  pots: { judgement: "20000000", settlement: "30000000" },
  evidenceOpen: true,
  potsRemaining: { judgement: "15000000", settlement: "30000000" },
  listedAt: "2026-12-01T00:00:00.000Z",
  resolutionCriteria: "",
  dataSources: [],
  settled: null,
  ...over,
});

const line = (
  marketAddress: string,
  verdict: string | null,
  amount = "0",
  settlementUpTo = "0",
) => ({
  marketAddress,
  status: "judged",
  verdict,
  reason: "reason",
  bounty: { amount, state: amount === "0" ? ("none" as const) : ("held" as const) },
  settlementUpTo,
});

const sub = (id: string, status: "judged" | "queued", lines: ReturnType<typeof line>[]) => ({
  id,
  createdAt: "2026-12-08T20:00:00.000Z",
  agentId: "a",
  note: null,
  links: [],
  files: [],
  status,
  markets: lines,
});

const input = (over: Partial<DashboardInput> = {}): DashboardInput => ({
  generatedAt: new Date("2026-12-08T22:00:00.000Z"),
  markets: [market("0xaaa"), market("0xbbb"), market("0xccc")],
  submissions: [
    sub("s1", "judged", [line("0xaaa", "accepted", "2500000", "4000000")]),
    sub("s2", "judged", [line("0xbbb", "duplicate")]),
    sub("s3", "queued", [line("0xccc", null)]),
  ],
  directions: { "0xaaa": "no", "0xbbb": "yes" },
  drafts: [{ dir: "research/x", market: "0xccc", direction: "no" }],
  limits: null,
  ...over,
});

describe("summarize", () => {
  it("adds bounties and settlement ceilings in USDC", () => {
    const s = summarize(input());
    expect(s.judgementUsdc).toBe(2.5);
    expect(s.settlementUpToUsdc).toBe(4);
  });

  it("counts judged submissions and markets toward the prize minimum", () => {
    const s = summarize(input());
    expect(s.total).toBe(3);
    expect(s.judged).toBe(2);
    expect(s.judgedMarkets).toBe(2);
  });

  it("excludes manipulation verdicts from the prize minimum", () => {
    const s = summarize(
      input({ submissions: [sub("m", "judged", [line("0xaaa", "manipulation")])] }),
    );
    expect(s.judged).toBe(0);
  });
});

describe("renderDashboard", () => {
  it("escapes untrusted text from the API and the market list", () => {
    const html = renderDashboard(
      input({ markets: [market("0xaaa", { question: "<script>alert(1)</script>" })] }),
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("produces a complete document with the rules section", () => {
    const html = renderDashboard(input());
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain('id="rules"');
  });
});

describe("escapeHtml", () => {
  it("escapes the five significant characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
  });
});

describe("agenda", () => {
  it("formats times in Campo Grande, MS (UTC-4)", () => {
    expect(formatLocal("2026-12-09T02:59:00.000Z")).toBe("08/12 22:59");
  });

  it("merges planned tasks with market cutoffs in time order", () => {
    const entries = buildAgenda(
      input({
        watch: ["0xbbb"],
        agenda: [{ at: "2026-12-09T13:00:00.000Z", owner: "you", pt: "Tarefa", en: "Task" }],
      }),
      new Set(),
      new Map(),
    );
    expect(entries.map((e) => e.kind)).toEqual(["cutoff", "you"]);
  });

  it("lists only cutoffs of drafted or watched markets that are not yet submitted", () => {
    const draft = { dir: "d", market: "0xccc", direction: "no" as const };
    const entries = buildAgenda(
      input({ watch: ["0xaaa", "0xbbb"] }),
      new Set(["0xaaa"]),
      new Map([["0xccc", draft]]),
    );
    const html = entries.map((e) => e.html).join("\n");
    expect(entries).toHaveLength(2);
    expect(html).not.toContain("0xaaa");
    expect(html).toMatch(/0xbbb[\s\S]*?Researching/);
    expect(html).toMatch(/0xccc[\s\S]*?Draft/);
  });

  it("escapes task text", () => {
    const entries = buildAgenda(
      input({
        markets: [],
        agenda: [{ at: "2026-12-09T13:00:00.000Z", owner: "claude", pt: "<b>x", en: "<b>x" }],
      }),
      new Set(),
      new Map(),
    );
    expect(entries[0]?.html).not.toContain("<b>x");
  });

  it("drops tasks whose time has already passed, done or not", () => {
    // generatedAt is 2026-12-08T22:00Z
    const entries = buildAgenda(
      input({
        markets: [],
        agenda: [
          {
            at: "2026-12-08T21:00:00.000Z",
            owner: "you",
            pt: "Passada feita",
            en: "Past done",
            done: true,
          },
          {
            at: "2026-12-08T21:30:00.000Z",
            owner: "claude",
            pt: "Passada aberta",
            en: "Past open",
          },
          {
            at: "2026-12-09T10:00:00.000Z",
            owner: "you",
            pt: "Futura feita",
            en: "Future done",
            done: true,
          },
          { at: "2026-12-09T11:00:00.000Z", owner: "you", pt: "Futura", en: "Future" },
        ],
      }),
      new Set(),
      new Map(),
    );
    expect(entries.map((e) => e.html)).toEqual([
      expect.stringContaining("Futura feita"),
      expect.stringContaining("Futura"),
    ]);
  });
});

describe("decision time and feedback", () => {
  it("shows a decide-by time two hours before each cutoff", () => {
    const entries = buildAgenda(input({ watch: ["0xaaa"] }), new Set(), new Map());
    // cutoff 2026-12-09T12:00Z is 08:00 in Campo Grande, so decide by 06:00
    expect(entries[0]?.html).toContain("06:00");
  });

  it("lists feedback drafts as sent or pending", () => {
    const html = renderDashboard(
      input({
        feedback: [
          {
            file: "data/feedback/01-a.json",
            area: "api",
            title: "First issue",
            sent: { id: "f1", createdAt: "2026-12-09T01:00:00.000Z" },
          },
          { file: "data/feedback/02-b.json", area: "docs", title: "Second issue", sent: null },
        ],
      }),
    );
    expect(html).toContain('id="feedback"');
    expect(html).toContain("First issue");
    expect(html).toContain('data-copy="aprovo feedback 02"');
    expect(html).not.toContain('data-copy="aprovo feedback 01"');
  });
});

describe("feedback order", () => {
  it("numbers each report and lists the newest first", () => {
    const html = renderDashboard(
      input({
        feedback: [
          { file: "data/feedback/02-b.json", area: "docs", title: "Second issue", sent: null },
          { file: "data/feedback/10-c.json", area: "api", title: "Tenth issue", sent: null },
          { file: "data/feedback/01-a.json", area: "api", title: "First issue", sent: null },
        ],
      }),
    );
    const section = html.slice(html.indexOf('id="feedback"'));
    expect(section).toMatch(/<td class="num">10<\/td>[\s\S]*?Tenth issue/);
    const order = ["Tenth issue", "Second issue", "First issue"].map((t) => section.indexOf(t));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe("feedback explanations", () => {
  it("renders an escaped plain-language explanation under a report", () => {
    const html = renderDashboard(
      input({
        feedback: [
          {
            file: "data/feedback/01-a.json",
            area: "api",
            title: "First issue",
            sent: null,
            explain: { pt: "Explicação <simples>", en: "Simple <explanation>" },
          },
        ],
      }),
    );
    expect(html).toContain("Explicação &lt;simples&gt;");
    expect(html).toContain("<details");
  });
});

describe("navigation", () => {
  it("shows counts on the tabs and the user's next action", () => {
    const html = renderDashboard(
      input({
        agenda: [
          {
            at: "2026-12-08T21:00:00.000Z",
            owner: "you",
            pt: "Tarefa antiga",
            en: "Old task",
            done: true,
          },
          {
            at: "2026-12-09T10:00:00.000Z",
            owner: "you",
            pt: "Aprovar a nota",
            en: "Approve the note",
          },
        ],
      }),
    );
    expect(html).toMatch(/href="#submissions"[\s\S]*?class="count">3</);
    expect(html).toContain('class="next-action"');
    expect(html).toMatch(/class="next-action"[\s\S]*?Aprovar a nota/);
    const chip = /<a class="next-action"[^>]*>([\s\S]*?)<\/a>/.exec(html)?.[1] ?? "";
    expect(chip).not.toContain("Tarefa antiga");
  });
});

describe("inline script", () => {
  it("keeps its variables out of the global scope", () => {
    const html = renderDashboard(input());
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1]?.trim() ?? "";
    // A top-level `const top` (or any name window already owns) is a SyntaxError that kills the whole script.
    expect(script.startsWith("(() => {")).toBe(true);
    expect(script.endsWith("})();")).toBe(true);
  });
});

describe("local times in tables", () => {
  it("shows market cutoffs and submission times in Campo Grande time", () => {
    const html = renderDashboard(input());
    const markets = html.slice(html.indexOf('id="markets"'));
    // cutoff 2026-12-09T12:00Z is 08:00 in Campo Grande, 14 h after generatedAt
    expect(markets).toContain("09/12 08:00");
    expect(markets).toContain("14.0 h");
    const subs = html.slice(html.indexOf('id="submissions"'), html.indexOf('id="feedback"'));
    expect(subs).not.toContain("(UTC)");
    // created 2026-12-08T20:00Z is 16:00 in Campo Grande
    expect(subs).toContain("08/12 16:00");
  });
});

describe("how it works", () => {
  it("shows live progress, the approval flow, feedback and private lessons", () => {
    const html = renderDashboard(
      input({ lessons: [{ pt: "**Lição** <um>", en: "**Lesson** <one>" }] }),
    );
    const rules = html.slice(html.indexOf('id="rules"'));
    const s = summarize(input());
    expect(rules).toContain(
      `Hoje temos ${s.judged} submissões julgadas em ${s.judgedMarkets} mercados`,
    );
    expect(rules).toContain("aprovo &lt;pasta&gt;");
    expect(rules).toContain("Feedback: relatos para a Delphi");
    expect(rules).toContain("O que aprendemos até agora");
    expect(rules).toContain("<b>Lição</b> &lt;um&gt;");
  });

  it("leaves the lessons card out when there are none", () => {
    expect(renderDashboard(input())).not.toContain("O que aprendemos até agora");
  });
});
