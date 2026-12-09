/**
 * delphi-evidence-miner CLI.
 *
 *   pnpm cli markets [--all]          open markets ranked by evidence cutoff
 *   pnpm cli show <address-prefix>    full resolution criteria and sources
 *   pnpm cli limits                   quotas, tier and terms status
 *   pnpm cli terms [--accept]         show the terms (accept only with the flag)
 *   pnpm cli check <research-dir>     run the quality gate without submitting
 *   pnpm cli submit <research-dir>    gate, confirm, submit, wait, log
 *   pnpm cli status [submission-id]   recent results, or one result
 *   pnpm cli dashboard                write data/dashboard.html (progress + rules)
 *   pnpm cli feedback <file.json>     send one feedback entry to Delphi (needs DELPHI_WALLET)
 *   pnpm cli sources [--every <sec>]  watch data/sources.json; print one line per change
 *
 * A research dir holds `submission.json`:
 *   { "market": "0x…", "direction": "yes" | "no", "note": "note.md",
 *     "links": ["https://…"], "files": ["source.pdf"] }
 */

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  fetchCompetitionMarkets,
  findMarket,
  rankMarkets,
  type CompetitionMarket,
  type Direction,
} from "./competition.ts";
import { EvidenceApiError } from "@gensyn-ai/gensyn-delphi-sdk";
import { describeError, evidenceClient, formatUsdc } from "./delphi.ts";
import {
  renderDashboard,
  type AgendaTask,
  type Bilingual,
  type Draft,
  type FeedbackStatus,
} from "./dashboard.ts";
import { listMyFeedback, sendFeedback, validateFeedback, type FeedbackEntry } from "./feedback.ts";
import { checkSubmission, type GateResult } from "./gate.ts";
import { checkSources, type Source, type SourceState } from "./sources.ts";
import { Ledger } from "./ledger.ts";

const ledger = new Ledger(resolve("data"));

interface SubmissionSpec {
  market: string;
  direction: Direction;
  note?: string;
  links?: string[];
  files?: string[];
}

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  switch (command) {
    case "markets":
      return markets(rest.includes("--all"));
    case "show":
      return show(required(rest[0], "address prefix"));
    case "limits":
      return limits();
    case "terms":
      return terms(rest.includes("--accept"));
    case "check":
      return void (await prepare(required(rest[0], "research dir")));
    case "submit":
      return submit(required(rest[0], "research dir"), rest.includes("--yes"));
    case "status":
      return status(rest[0]);
    case "dashboard":
      return dashboard();
    case "feedback":
      return feedback(required(rest[0], "feedback JSON file"), rest.includes("--yes"));
    case "sources":
      return sources(Number(rest[rest.indexOf("--every") + 1] ?? 0) || 0);
    default:
      console.log(
        await readFile(new URL(import.meta.url), "utf8").then(
          (src) => /\/\*\*([\s\S]*?)\*\//.exec(src)?.[1] ?? "",
        ),
      );
  }
}

function required(value: string | undefined, what: string): string {
  if (value === undefined) throw new Error(`missing argument: ${what}`);
  return value;
}

async function markets(all: boolean): Promise<void> {
  const list = await fetchCompetitionMarkets();
  const locks = await Promise.all(list.map((m) => ledger.lockedDirection(m.address)));
  const lockOf = new Map(list.map((m, i) => [m.address, locks[i]]));
  const ranked = rankMarkets(list);
  console.log(
    `${ranked.length} of ${list.length} markets accept evidence now (UTC ${new Date().toISOString()})\n`,
  );
  console.log("cutoff  yes%  judg.left  score  tier  lock  market    question");
  const rows = all ? ranked : ranked.filter((r) => r.market.potsRemaining.judgement !== "0");
  for (const { market, hoursToCutoff, score } of rows) {
    console.log(
      [
        `${hoursToCutoff.toFixed(1)}h`.padStart(6),
        `${(market.odds.yes * 100).toFixed(0)}%`.padStart(5),
        formatUsdc(market.potsRemaining.judgement).padStart(10),
        score.toFixed(1).padStart(6),
        market.marketTier.padStart(5),
        (lockOf.get(market.address) ?? "-").padStart(5),
        ` ${market.address.slice(0, 8)}`,
        ` ${market.question.slice(0, 100)}`,
      ].join(" "),
    );
  }
}

async function marketByPrefix(prefix: string): Promise<CompetitionMarket> {
  const market = findMarket(await fetchCompetitionMarkets(), prefix);
  if (market === undefined) throw new Error(`no competition market matches ${prefix}`);
  return market;
}

async function show(prefix: string): Promise<void> {
  const m = await marketByPrefix(prefix);
  console.log(`${m.question}\n`);
  console.log(`address        ${m.address}`);
  console.log(`url            ${m.delphiUrl}`);
  console.log(`category/tier  ${m.category} / ${m.marketTier} (wave ${m.wave})`);
  console.log(`odds yes       ${(m.odds.yes * 100).toFixed(1)}%`);
  console.log(
    `evidence open  ${m.evidenceOpen}, cutoff ${m.evidenceCutoffAt}, closes ${m.closesAt}`,
  );
  console.log(
    `pots left      judgement ${formatUsdc(m.potsRemaining.judgement)} / settlement ${formatUsdc(m.potsRemaining.settlement)}`,
  );
  console.log(`locked to      ${(await ledger.lockedDirection(m.address)) ?? "-"}`);
  console.log(`sources        ${m.dataSources.join("\n               ")}\n`);
  console.log(m.resolutionCriteria);
}

async function limits(): Promise<void> {
  const client = evidenceClient();
  const { data, meta } = await client.getLimits();
  console.log(JSON.stringify(data, null, 2));
  if (meta.warnings) console.log(`warnings: ${meta.warnings}`);
  const { data: t } = await client.getTerms();
  console.log(
    `terms ${t.version}: ${t.acceptedAt === null ? "NOT accepted" : `accepted ${t.acceptedAt}`} (${t.url})`,
  );
}

async function terms(accept: boolean): Promise<void> {
  const client = evidenceClient();
  const { data } = await client.getTerms();
  console.log(`terms ${data.version}: ${data.url}`);
  if (data.acceptedAt !== null) return console.log(`accepted ${data.acceptedAt}`);
  if (!accept) return console.log("not accepted. Read them, then run: pnpm cli terms --accept");
  const { data: done } = await client.acceptTerms(data.version);
  console.log(`accepted ${done.version} at ${done.acceptedAt}`);
}

interface Prepared {
  spec: SubmissionSpec;
  market: CompetitionMarket;
  note: string;
  files: Blob[];
  gate: GateResult;
}

async function prepare(dir: string): Promise<Prepared> {
  const spec = JSON.parse(await readFile(join(dir, "submission.json"), "utf8")) as SubmissionSpec;
  if (spec.direction !== "yes" && spec.direction !== "no")
    throw new Error('direction must be "yes" or "no"');
  const market = await marketByPrefix(spec.market);
  const note = spec.note === undefined ? "" : (await readFile(join(dir, spec.note), "utf8")).trim();
  const files: Blob[] = [];
  for (const name of spec.files ?? []) {
    const type = MIME[extname(name).toLowerCase()];
    if (type === undefined) throw new Error(`unsupported file type: ${name}`);
    files.push(new File([await readFile(join(dir, name))], basename(name), { type }));
  }
  const links = spec.links ?? [];
  const gate = checkSubmission({
    note,
    links,
    fileCount: files.length,
    direction: spec.direction,
    lockedDirection: await ledger.lockedDirection(market.address),
    market,
  });

  console.log(`market     ${market.question}`);
  console.log(
    `direction  ${spec.direction}   cutoff ${market.evidenceCutoffAt}   odds yes ${(market.odds.yes * 100).toFixed(0)}%`,
  );
  console.log(
    `items      note(${note.length} chars) + ${links.length} link(s) + ${files.length} file(s)`,
  );
  for (const e of gate.errors) console.log(`  ERROR   ${e.code}: ${e.message}`);
  for (const w of gate.warnings) console.log(`  warning ${w.code}: ${w.message}`);
  console.log(gate.ok ? "gate: PASS" : "gate: FAIL");
  return { spec, market, note, files, gate };
}

async function submit(dir: string, yes: boolean): Promise<void> {
  const p = await prepare(dir);
  if (!p.gate.ok) throw new Error("quality gate failed; nothing was sent");

  const client = evidenceClient();
  const { data: entry } = await client.getEntryState(p.market.address);
  if (!entry.canSubmit)
    throw new Error(`entry state: cannot submit (${entry.reason ?? "no reason given"})`);
  const { data: lim } = await client.getLimits();
  console.log(
    `entry: ${entry.remainingOnMarket} left on market, pot ${formatUsdc(entry.judgementPotRemainingBaseUnits)}; ` +
      `${lim.submitsLeftThisHour}/${lim.submitsPerHour} this hour; daily cap left ${formatUsdc(lim.dailyCapLeft)}`,
  );

  if (!yes) {
    console.log(`\n----- note -----\n${p.note}\n----------------`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("Submit this evidence? Type 'submit' to confirm: ");
    rl.close();
    if (answer.trim() !== "submit") return console.log("cancelled; nothing was sent");
  }

  await ledger.lockDirection(p.market.address, p.spec.direction);
  const { data: sub } = await client.submitEvidence({
    marketAddress: p.market.address,
    ...(p.note ? { note: p.note } : {}),
    ...(p.spec.links?.length ? { links: p.spec.links } : {}),
    ...(p.files.length ? { files: p.files } : {}),
  });
  await ledger.append({
    at: new Date().toISOString(),
    event: "submitted",
    market: p.market.address,
    direction: p.spec.direction,
    dir,
    submissionId: sub.id,
    status: sub.status,
  });
  console.log(`submitted ${sub.id}: ${sub.status}`);
  if (sub.status === "rejected")
    return console.log(
      `rejected by content check (${sub.code ?? "no code"}); counts toward the market limit`,
    );

  await waitAndRecord(client, sub.id);
}

/** Polls until the verdict arrives, riding out transient API errors (5xx, 429). */
async function waitAndRecord(client: ReturnType<typeof evidenceClient>, id: string): Promise<void> {
  const deadline = Date.now() + 30 * 60_000;
  for (let attempt = 1; ; attempt++) {
    try {
      const remaining = Math.max(deadline - Date.now(), 1_000);
      const { data: done } = await client.waitForSubmission(id, { timeoutMs: remaining });
      return await recordResult(done.id, done.status, done.markets);
    } catch (error) {
      const retryable = error instanceof EvidenceApiError && error.retryable;
      if (!retryable || Date.now() >= deadline) {
        console.error(`still waiting on ${id}; check later with: pnpm cli status ${id}`);
        throw error;
      }
      const delaySeconds =
        (error as EvidenceApiError).retryAfterSeconds ?? Math.min(15 * attempt, 60);
      console.error(`transient error (${describeError(error)}); retrying in ${delaySeconds}s`);
      await new Promise((r) => setTimeout(r, delaySeconds * 1_000));
    }
  }
}

async function recordResult(
  id: string,
  state: string,
  lines: {
    marketAddress: string;
    verdict: string | null;
    reason: string | null;
    bounty: { amount: string; state: string } | null;
    settlementUpTo: string | null;
    zeroPayReason?: string;
  }[],
): Promise<void> {
  console.log(`${id}: ${state}`);
  for (const line of lines) {
    console.log(
      `  ${line.marketAddress.slice(0, 8)} verdict=${line.verdict ?? "-"} bounty=${formatUsdc(line.bounty?.amount)} (${line.bounty?.state ?? "-"})` +
        ` settlementUpTo=${formatUsdc(line.settlementUpTo)}${line.zeroPayReason ? ` zeroPay=${line.zeroPayReason}` : ""}`,
    );
    if (line.reason) console.log(`    reason: ${line.reason}`);
    await ledger.append({
      at: new Date().toISOString(),
      event: "result",
      market: line.marketAddress,
      submissionId: id,
      status: state,
      ...line,
    });
  }
}

async function status(id: string | undefined): Promise<void> {
  const client = evidenceClient();
  if (id !== undefined) {
    const { data } = await client.getSubmission(id);
    return recordResult(data.id, data.status, data.markets);
  }
  const { data } = await client.listSubmissions({ limit: 50 });
  let total = 0;
  for (const s of data.items) {
    for (const line of s.markets) {
      total += Number(line.bounty?.amount ?? 0);
      console.log(
        `${s.createdAt}  ${s.id}  ${s.status.padEnd(8)} ${line.marketAddress.slice(0, 8)} ${(line.verdict ?? "-").padEnd(14)} ` +
          `bounty ${formatUsdc(line.bounty?.amount)} settle<=${formatUsdc(line.settlementUpTo)}`,
      );
    }
  }
  console.log(`\njudgement bounties on this page: ${(total / 1e6).toFixed(2)} USDC`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(`error: ${describeError(error)}`);
  process.exitCode = 1;
});

async function dashboard(): Promise<void> {
  const client = evidenceClient();
  const [markets, limitsResult, directions] = await Promise.all([
    fetchCompetitionMarkets(),
    client.getLimits(),
    ledger.locks(),
  ]);

  const submissions = [];
  let cursor: string | null = null;
  do {
    const { data } = await client.listSubmissions({ limit: 100, ...(cursor ? { cursor } : {}) });
    submissions.push(...data.items);
    cursor = data.nextCursor;
  } while (cursor);

  const submitted = new Set(
    submissions.flatMap((s) => s.markets.map((l) => l.marketAddress.toLowerCase())),
  );
  const drafts: Draft[] = [];
  for (const entry of await readdir("research", { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    try {
      const spec = JSON.parse(
        await readFile(join("research", entry.name, "submission.json"), "utf8"),
      ) as SubmissionSpec;
      const market = findMarket(markets, spec.market);
      if (market && !submitted.has(market.address.toLowerCase())) {
        drafts.push({ dir: entry.name, market: market.address, direction: spec.direction });
      }
    } catch {
      // not a research dir with a valid submission.json
    }
  }

  const html = renderDashboard({
    generatedAt: new Date(),
    markets,
    submissions,
    directions,
    drafts,
    limits: limitsResult.data as unknown as Record<string, unknown>,
    agenda: await readFile(join("data", "agenda.json"), "utf8")
      .then((raw) => JSON.parse(raw) as AgendaTask[])
      .catch(() => []),
    feedback: await feedbackStatuses(),
    watch: await readFile(join("data", "watch.json"), "utf8")
      .then((raw) => JSON.parse(raw) as string[])
      .catch(() => []),
    lessons: await readFile(join("data", "how-notes.json"), "utf8")
      .then((raw) => JSON.parse(raw) as Bilingual[])
      .catch(() => []),
  });
  await mkdir("data", { recursive: true });
  const out = resolve("data", "dashboard.html");
  await writeFile(out, html, "utf8");
  console.log(`wrote ${out}`);
}

async function feedback(file: string, yes: boolean): Promise<void> {
  const entry = JSON.parse(await readFile(file, "utf8")) as FeedbackEntry;
  const problems = validateFeedback(entry);
  if (problems.length > 0) throw new Error(`invalid feedback: ${problems.join("; ")}`);
  const apiKey = process.env["DELPHI_API_ACCESS_KEY"];
  const wallet = process.env["DELPHI_WALLET"];
  if (!apiKey) throw new Error("DELPHI_API_ACCESS_KEY is not set");
  if (!wallet)
    throw new Error("DELPHI_WALLET is not set (the Delphi wallet the API key was created with)");

  console.log(`area   ${entry.area}\ntitle  ${entry.title ?? "-"}\n\n${entry.text}\n`);
  if (!yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("Send this feedback? Type 'send' to confirm: ");
    rl.close();
    if (answer.trim() !== "send") return console.log("cancelled; nothing was sent");
  }
  const { id, createdAt } = await sendFeedback(entry, apiKey, wallet);
  await ledger.append({
    at: createdAt,
    event: "feedback",
    market: entry.marketId ?? "-",
    feedbackId: id,
    file,
  });
  console.log(`sent feedback ${id} at ${createdAt}`);
}

/** Drafts in data/feedback matched to sent entries (API by title, else the local log by file). */
async function feedbackStatuses(): Promise<FeedbackStatus[]> {
  const dir = join("data", "feedback");
  const files = (await readdir(dir).catch(() => [] as string[]))
    .filter((f) => f.endsWith(".json"))
    .sort();
  const apiKey = process.env["DELPHI_API_ACCESS_KEY"] ?? "";
  const sent = await listMyFeedback(apiKey).catch(() => []);
  const logged = (await ledger.records()).filter((r) => r["event"] === "feedback");
  const notes = await readFile(join("data", "feedback-notes.json"), "utf8")
    .then((raw) => JSON.parse(raw) as Record<string, { pt: string; en: string }>)
    .catch(() => ({}) as Record<string, { pt: string; en: string }>);
  const out: FeedbackStatus[] = [];
  for (const name of files) {
    const file = `${dir}/${name}`;
    const entry = JSON.parse(await readFile(join(dir, name), "utf8")) as FeedbackEntry;
    const title = entry.title ?? name;
    const fromApi = sent.find((s) => s.title === entry.title);
    const fromLog = logged.find((r) => String(r["file"]).replaceAll("\\", "/") === file);
    const match = fromApi
      ? { id: fromApi.id, createdAt: fromApi.createdAt }
      : fromLog
        ? { id: String(fromLog["feedbackId"]), createdAt: fromLog.at }
        : null;
    const explain = notes[name];
    out.push({ file, area: entry.area, title, sent: match, ...(explain ? { explain } : {}) });
  }
  return out;
}

/**
 * Polls the primary sources in data/sources.json and prints one line per change
 * (or failure), so a monitor can wake the agent. With --every it loops forever.
 */
async function sources(everySeconds: number): Promise<void> {
  const list = JSON.parse(await readFile(join("data", "sources.json"), "utf8")) as Source[];
  const statePath = join("data", "source-state.json");
  const state = (await readFile(statePath, "utf8")
    .then((t) => JSON.parse(t) as SourceState)
    .catch(() => ({}))) as SourceState;
  for (;;) {
    const fresh = JSON.parse(await readFile(join("data", "sources.json"), "utf8")) as Source[];
    const result = await checkSources(fresh.length > 0 ? fresh : list, state);
    await writeFile(statePath, JSON.stringify(state, null, 2) + "\n");
    const stamp = new Date().toISOString().slice(11, 16);
    if (result.baselined.length > 0)
      console.log(`${stamp} BASELINE ${result.baselined.join(", ")}`);
    for (const c of result.changes) {
      const sample = c.added
        .slice(0, 6)
        .map((l) => l.slice(0, 200))
        .join(" || ");
      console.log(
        `${stamp} CHANGE ${c.source.id} market=${c.source.market} ${c.source.url} :: ${sample}`,
      );
    }
    for (const e of result.errors) console.log(`${stamp} ERROR ${e.id}: ${e.message}`);
    if (everySeconds <= 0) return;
    await new Promise((r) => setTimeout(r, everySeconds * 1000));
  }
}
