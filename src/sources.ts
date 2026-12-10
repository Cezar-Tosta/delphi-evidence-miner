/**
 * Source watcher: polls the primary sources behind a few markets and reports
 * what changed, so a fresh fact is noticed minutes after it appears instead of
 * at the next scheduled check. It only reads public pages; it never submits.
 */

import { parseCompetitionHtml } from "./competition.ts";

export type SourceKind = "html" | "github-releases" | "text" | "delphi-markets";

export interface Source {
  /** Short id used in reports, e.g. "bun-releases". */
  id: string;
  /** Market address prefix the source belongs to. */
  market: string;
  url: string;
  kind: SourceKind;
  /** Optional note shown with a change, e.g. what to look for. */
  hint?: string;
  /** Optional case-insensitive regex: only new lines matching it count as a change (for busy feeds). */
  match?: string;
}

export interface SourceSnapshot {
  text: string;
  checkedAt: string;
  /** Set while the source is failing, so a failure is reported only once. */
  failing?: string;
  /** Lines seen before that have since left the page, so a feed that reshuffles does not repeat them. */
  seen?: string[];
}

export type SourceState = Record<string, SourceSnapshot>;

export interface SourceChange {
  source: Source;
  added: string[];
}

export interface CheckResult {
  changes: SourceChange[];
  baselined: string[];
  errors: { id: string; message: string }[];
}

const MAX_TEXT = 200_000;
const MAX_SEEN = 3000;

/** Turns a fetched body into comparable text lines. */
export function normalize(body: string, kind: SourceKind): string {
  if (kind === "github-releases") {
    const releases = JSON.parse(body) as {
      tag_name?: string;
      name?: string;
      published_at?: string;
    }[];
    return releases
      .map((r) => [r.tag_name ?? "", r.name ?? "", r.published_at ?? ""].join(" | "))
      .join("\n");
  }
  if (kind === "delphi-markets") {
    // One line per market open for evidence: a new market or a change in odds shows up as a new line.
    // The pot is left out: it drops with every submission, most of which move nothing.
    return parseCompetitionHtml(body)
      .filter((m) => m.evidenceOpen)
      .map(
        (m) =>
          `${m.address.slice(0, 8)} | yes ${Math.round(m.odds.yes * 100)}% | ${m.question}`,
      )
      .join("\n");
  }
  let text = body;
  if (kind === "html") {
    text = text
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<lastBuildDate>[\s\S]*?<\/lastBuildDate>/gi, " ")
      .replace(/\s+/g, " ")
      .replace(
        /<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/td|\/th|\/title|\/item|\/entry|\/description)\b[^>]*>/gi,
        "\n",
      )
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (line !== "") lines.push(line);
  }
  return lines.join("\n").slice(0, MAX_TEXT);
}

/** Lines in `after` that did not appear anywhere in `before`. */
export function newLines(before: string, after: string): string[] {
  const seen = new Set(before.split("\n"));
  const out: string[] = [];
  for (const line of after.split("\n")) {
    if (!seen.has(line)) out.push(line);
  }
  return out;
}

/** Fetches every source once, updates `state` in place and reports changes. */
export async function checkSources(
  sources: Source[],
  state: SourceState,
  fetchFn: (url: string) => Promise<Response> = (url) =>
    fetch(url, { headers: { "user-agent": "delphi-evidence-miner source watcher" } }),
): Promise<CheckResult> {
  const result: CheckResult = { changes: [], baselined: [], errors: [] };
  const now = new Date().toISOString();
  for (const source of sources) {
    const previous = state[source.id];
    let text: string;
    try {
      const res = await fetchFn(source.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text = normalize(await res.text(), source.kind);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (previous?.failing === undefined) result.errors.push({ id: source.id, message });
      state[source.id] = { ...previous, text: previous?.text ?? "", checkedAt: now, failing: message };
      continue;
    }
    if (previous === undefined || previous.text === "") {
      result.baselined.push(source.id);
    } else if (previous.text !== text) {
      const pattern = source.match === undefined ? undefined : new RegExp(source.match, "i");
      const known = [previous.text, ...(previous.seen ?? [])].join("\n");
      const added = newLines(known, text).filter((l) => pattern === undefined || pattern.test(l));
      if (added.length > 0) result.changes.push({ source, added });
    }
    const current = new Set(text.split("\n"));
    const seen = new Set<string>();
    for (const line of [...(previous?.text.split("\n") ?? []), ...(previous?.seen ?? [])]) {
      if (line !== "" && !current.has(line)) seen.add(line);
    }
    state[source.id] = { text, checkedAt: now, seen: [...seen].slice(0, MAX_SEEN) };
  }
  return result;
}
