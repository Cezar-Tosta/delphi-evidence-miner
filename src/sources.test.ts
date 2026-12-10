import { describe, expect, it } from "vitest";
import { checkSources, newLines, normalize, type Source, type SourceState } from "./sources.ts";

const page = (body: string): Response => new Response(body, { status: 200 });

describe("normalize", () => {
  it("drops scripts, styles and tags, and splits text into trimmed lines", () => {
    const html =
      "<html><head><style>p{}</style><script>var x=1</script></head><body><h1>Agenda</h1><p>Item  4:\n PL 2331</p></body></html>";
    expect(normalize(html, "html")).toBe("Agenda\nItem 4: PL 2331");
  });

  it("drops the feed build time, which changes on every fetch", () => {
    const rss = (t: string) =>
      `<rss><channel><title>News</title><lastBuildDate>${t}</lastBuildDate><item><title>A</title></item></channel></rss>`;
    expect(normalize(rss("Wed, 09 Dec 2026 20:50:00 GMT"), "html")).toBe(
      normalize(rss("Wed, 09 Dec 2026 20:55:00 GMT"), "html"),
    );
  });

  it("keeps only tag, name and publish time from a GitHub releases list", () => {
    const json = JSON.stringify([
      {
        tag_name: "v1.4.6",
        name: "Bun v1.4.6",
        published_at: "2026-12-10T01:00:00Z",
        body: "long notes",
      },
    ]);
    expect(normalize(json, "github-releases")).toBe("v1.4.6 | Bun v1.4.6 | 2026-12-10T01:00:00Z");
  });
});

describe("normalize delphi-markets", () => {
  const market = (address: string, judgement: string, evidenceOpen = true) => ({
    address,
    question: `Question ${address}?`,
    odds: { yes: 0.553, no: 0.447 },
    evidenceOpen,
    potsRemaining: { judgement, settlement: "30000000" },
    resolutionCriteria: "",
  });
  const page = (markets: unknown[]) =>
    `<script>self.__next_f.push([1,${JSON.stringify(`1:${JSON.stringify({ markets })}\n`)}])</script>`;

  it("lists open markets with their odds, leaving out the pot so routine submissions stay quiet", () => {
    const text = normalize(
      page([market("0xaaaa1111bbbb", "18630000"), market("0xcccc2222dddd", "5000000", false)]),
      "delphi-markets",
    );
    expect(text).toBe("0xaaaa11 | yes 55% | Question 0xaaaa1111bbbb?");
  });
});

describe("newLines", () => {
  it("returns lines present now but not before", () => {
    expect(newLines("a\nb", "a\nb\nc\nd")).toEqual(["c", "d"]);
    expect(newLines("a", "a")).toEqual([]);
  });
});

describe("checkSources", () => {
  const source: Source = {
    id: "bun",
    market: "0x921e39",
    url: "https://example.org/r",
    kind: "html",
  };

  it("records a baseline on first sight without reporting a change", async () => {
    const state: SourceState = {};
    const result = await checkSources([source], state, async () => page("<p>one</p>"));
    expect(result.changes).toEqual([]);
    expect(result.baselined).toEqual(["bun"]);
    expect(state["bun"]?.text).toBe("one");
  });

  it("reports what changed since the last check", async () => {
    const state: SourceState = { bun: { text: "one", checkedAt: "2026-12-09T00:00:00Z" } };
    const result = await checkSources([source], state, async () => page("<p>one</p><p>two</p>"));
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]?.added).toEqual(["two"]);
    expect(state["bun"]?.text).toBe("one\ntwo");
  });

  it("ignores new lines that do not match the source's filter", async () => {
    const feed: Source = { ...source, id: "feed", match: "impeach" };
    const state: SourceState = { feed: { text: "old", checkedAt: "2026-12-09T00:00:00Z" } };
    const quiet = await checkSources([feed], state, async () => page("<p>old</p><p>weather</p>"));
    expect(quiet.changes).toEqual([]);
    const hit = await checkSources([feed], state, async () =>
      page("<p>old</p><p>weather</p><p>Assembly passes Impeachment motion</p>"),
    );
    expect(hit.changes[0]?.added).toEqual(["Assembly passes Impeachment motion"]);
  });

  it("does not report a line again when it drops out of a feed and comes back", async () => {
    const state: SourceState = {};
    const pages = ["<p>a</p><p>b</p>", "<p>a</p><p>c</p>", "<p>a</p><p>b</p><p>c</p>"];
    const results = [];
    for (const body of pages) results.push(await checkSources([source], state, async () => page(body)));
    expect(results[1]?.changes[0]?.added).toEqual(["c"]);
    expect(results[2]?.changes).toEqual([]);
  });

  it("reports a fetch failure once and keeps the old text", async () => {
    const state: SourceState = { bun: { text: "one", checkedAt: "2026-12-09T00:00:00Z" } };
    const fail = async (): Promise<Response> => new Response("down", { status: 503 });
    const first = await checkSources([source], state, fail);
    const second = await checkSources([source], state, fail);
    expect(first.errors).toEqual([{ id: "bun", message: "HTTP 503" }]);
    expect(second.errors).toEqual([]);
    expect(state["bun"]?.text).toBe("one");
  });

  it("does not report again when a failing source only changes its error message", async () => {
    const state: SourceState = { bun: { text: "one", checkedAt: "2026-12-09T00:00:00Z" } };
    const notFound = async (): Promise<Response> => new Response("", { status: 404 });
    const offline = async (): Promise<Response> => {
      throw new Error("fetch failed");
    };
    const first = await checkSources([source], state, notFound);
    const second = await checkSources([source], state, offline);
    const third = await checkSources([source], state, notFound);
    expect(first.errors).toHaveLength(1);
    expect(second.errors).toEqual([]);
    expect(third.errors).toEqual([]);
  });
});
