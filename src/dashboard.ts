/**
 * Renders a self-contained HTML dashboard: progress so far (from the Evidence
 * API), the live market board (from the competition page) and a plain-language
 * explanation of the competition's business rules.
 *
 * The page is bilingual (Portuguese by default, English toggle). Every string
 * that comes from the API or the market list is escaped.
 */

import type { Submission } from "@gensyn-ai/gensyn-delphi-sdk";
import { rankMarkets, type CompetitionMarket, type Direction } from "./competition.ts";

export interface Draft {
  dir: string;
  market: string;
  direction: Direction;
}

export interface DashboardInput {
  generatedAt: Date;
  markets: CompetitionMarket[];
  submissions: Submission[];
  /** Direction per market address (lowercase), from the local direction lock. */
  directions: Record<string, Direction>;
  drafts: Draft[];
  limits: Record<string, unknown> | null;
  /** Planned tasks, kept privately in data/agenda.json. */
  agenda?: AgendaTask[];
  /** Feedback drafts in data/feedback and whether each one was sent. */
  feedback?: FeedbackStatus[];
  /** Address prefixes of markets being researched, kept privately in data/watch.json. */
  watch?: string[];
  /** "What we have learned so far" entries for How it works, kept privately in data/how-notes.json. */
  lessons?: Bilingual[];
}

export interface Bilingual {
  pt: string;
  en: string;
}

export interface FeedbackStatus {
  file: string;
  area: string;
  title: string;
  sent: { id: string; createdAt: string } | null;
  /** Plain-language explanation for the dashboard, from data/feedback-notes.json. */
  explain?: { pt: string; en: string };
}

/** Time we keep before a cutoff to research, gate and get the user's approval. */
export const DECISION_LEAD_MS = 2 * 3_600_000;

export type AgendaOwner = "you" | "claude" | "milestone";

export interface AgendaTask {
  /** ISO 8601 UTC. */
  at: string;
  owner: AgendaOwner;
  pt: string;
  en: string;
  done?: boolean;
}

interface AgendaEntry {
  at: string;
  kind: AgendaOwner | "cutoff";
  html: string;
  done: boolean;
}

export const COMPETITION_CLOSE = "2026-12-11T17:00:00.000Z";
/** The user is in Campo Grande, MS (UTC-4, no daylight saving). */
const TIME_ZONE = "America/Campo_Grande";
const ZONE_LABEL = "Campo Grande (MS)";

/** "09/12 10:30" in the local time zone. */
export function formatLocal(iso: string): string {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
  }).format(d);
  const time = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
  return `${date} ${time}`;
}

const localDay = (iso: string): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));

/** Merges planned tasks with every open market's evidence cutoff, in time order. */
export function buildAgenda(
  input: DashboardInput,
  submitted: Set<string>,
  drafts: Map<string, Draft>,
): AgendaEntry[] {
  const now = input.generatedAt.getTime();
  const watch = (input.watch ?? []).map((prefix) => prefix.toLowerCase());
  const entries: AgendaEntry[] = (input.agenda ?? [])
    .filter((task) => Date.parse(task.at) >= now)
    .map((task) => ({
      at: task.at,
      kind: task.owner,
      html: t(escapeHtml(task.pt), escapeHtml(task.en)),
      done: task.done === true,
    }));
  for (const m of input.markets) {
    if (!m.evidenceOpen || m.status !== "open" || Date.parse(m.evidenceCutoffAt) <= now) continue;
    const key = m.address.toLowerCase();
    // Only markets with something to decide: a draft note or active research, not yet submitted.
    if (submitted.has(key)) continue;
    const watched = watch.some((prefix) => key.startsWith(prefix));
    if (!drafts.has(key) && !watched) continue;
    const state = drafts.has(key)
      ? ` <span class="badge warn">${t("Rascunho", "Draft")}</span>`
      : ` <span class="badge neutral">${t("Pesquisando", "Researching")}</span>`;
    entries.push({
      at: m.evidenceCutoffAt,
      kind: "cutoff",
      html: `${escapeHtml(m.question)}${state}<span class="decide">${t("decidir até", "decide by")} <b>${formatLocal(new Date(Date.parse(m.evidenceCutoffAt) - DECISION_LEAD_MS).toISOString()).slice(6)}</b> · ${t("prazo final da Delphi", "Delphi's hard cutoff")} ${formatLocal(m.evidenceCutoffAt).slice(6)}</span>`,
      done: false,
    });
  }
  entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.kind === "cutoff" ? 1 : -1));
  return entries;
}

const OWNER: Record<AgendaEntry["kind"], { cls: string; pt: string; en: string }> = {
  you: { cls: "you", pt: "Você", en: "You" },
  claude: { cls: "claude", pt: "Claude", en: "Claude" },
  milestone: { cls: "milestone", pt: "Marco", en: "Milestone" },
  cutoff: { cls: "cutoff", pt: "Prazo Delphi", en: "Delphi cutoff" },
};

function renderAgenda(entries: AgendaEntry[], now: Date): string {
  const weekday = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    weekday: "long",
    day: "2-digit",
    month: "long",
  });
  const weekdayEn = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    weekday: "long",
    day: "2-digit",
    month: "long",
  });
  const time = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  let html = "";
  let day = "";
  for (const e of entries) {
    const d = localDay(e.at);
    if (d !== day) {
      if (day) html += "</ol>";
      day = d;
      const when = new Date(e.at);
      html += `<h3>${t(escapeHtml(weekday.format(when)), escapeHtml(weekdayEn.format(when)))}</h3><ol class="agenda">`;
    }
    const past = e.done || (Date.parse(e.at) < now.getTime() && e.kind === "cutoff");
    const o = OWNER[e.kind];
    html += `<li class="${o.cls}${past ? " past" : ""}"><time>${time.format(new Date(e.at))}</time><span class="owner ${o.cls}">${t(o.pt, o.en)}</span><span class="what">${e.html}</span></li>`;
  }
  if (day) html += "</ol>";
  return `<section id="agenda">
  <h2>${t(`Agenda: próximas atividades (horário de ${ZONE_LABEL})`, `Agenda: next activities (${ZONE_LABEL} time)`)}</h2>
  <p class="muted">${t("Três tipos de linha:", "Three kinds of row:")}</p>
  <ul class="legend">
    <li><span class="owner you">${t("Você", "You")}</span> ${t("uma ação sua: aprovar e enviar uma evidência, rodar um comando, preencher o BUIDL.", "an action for you: approve and submit evidence, run a command, fill in the BUIDL.")}</li>
    <li><span class="owner claude">Claude</span> ${t("o que eu faço sozinho: pesquisar, preparar e verificar notas, checar fatos agendados. Quando houver algo para enviar, eu peço a sua aprovação.", "what I do on my own: research, draft and gate notes, run scheduled checks. When there is something to submit, I ask for your approval.")}</li>
    <li><span class="owner cutoff">${t("Prazo Delphi", "Delphi cutoff")}</span> ${t("o horário oficial em que o mercado <b>para de aceitar evidências</b>. Não é uma tarefa: é um limite. Só aparecem mercados com <b>Rascunho</b> (nota pronta, ainda não enviada) ou <b>Pesquisando</b> (estou procurando um fato novo); a lista completa fica em Mercados abertos. Na linha aparece também <b>decidir até</b>, 2 horas antes, que é o último horário seguro para você me pedir aquele mercado ou aprovar uma nota.", "the official time the market <b>stops accepting evidence</b>. It is not a task, it is a limit. Only markets with a <b>Draft</b> (note ready, not yet submitted) or under <b>Researching</b> (I am looking for a fresh fact) appear here; the full list is under Open markets. Each row also shows <b>decide by</b>, 2 hours earlier: the last safe time to ask me for that market or approve a note.")}</li>
  </ul>
  <p class="muted">${t(
    "Você não precisa pedir cada envio: eu pesquiso por conta própria, sigo a ordem dos prazos e chamo você quando uma nota estiver pronta. Se quiser um mercado específico, peça antes do “decidir até”. Itens com horário já passado saem da agenda; itens concluídos antes do horário aparecem esmaecidos.",
    "You don't need to request each submission: I research on my own in cutoff order and call you when a note is ready. If you want a specific market, ask before its “decide by” time. Items whose time has passed drop off the agenda; items finished early are dimmed.",
  )}</p>
  ${html || `<p class="muted">${t("Nada agendado.", "Nothing scheduled.")}</p>`}
</section>`;
}

export interface Summary {
  total: number;
  judged: number;
  judgedMarkets: number;
  judgementUsdc: number;
  settlementUpToUsdc: number;
  byVerdict: Record<string, number>;
}

const PRIZE_MIN_JUDGED = 10;
const PRIZE_MIN_MARKETS = 3;

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const usdc = (baseUnits: string | null | undefined): number =>
  baseUnits ? Number(baseUnits) / 1e6 : 0;

export function summarize(input: DashboardInput): Summary {
  let judged = 0;
  let judgementUsdc = 0;
  let settlementUpToUsdc = 0;
  const markets = new Set<string>();
  const byVerdict: Record<string, number> = {};
  for (const s of input.submissions) {
    for (const line of s.markets) {
      const verdict = line.verdict ?? s.status;
      byVerdict[verdict] = (byVerdict[verdict] ?? 0) + 1;
      judgementUsdc += usdc(line.bounty?.amount);
      settlementUpToUsdc += usdc(line.settlementUpTo);
      if (line.verdict !== null && line.verdict !== "manipulation") {
        judged++;
        markets.add(line.marketAddress.toLowerCase());
      }
    }
  }
  return {
    total: input.submissions.length,
    judged,
    judgedMarkets: markets.size,
    judgementUsdc,
    settlementUpToUsdc,
    byVerdict,
  };
}

/** Bilingual text: Portuguese first, English second. Both arguments are trusted HTML. */
const t = (pt: string, en: string): string =>
  `<span class="l-pt">${pt}</span><span class="l-en">${en}</span>`;

interface VerdictStyle {
  tone: "good" | "warn" | "bad" | "neutral";
  icon: string;
  pt: string;
  en: string;
}

const VERDICTS: Record<string, VerdictStyle> = {
  accepted: { tone: "good", icon: "✓", pt: "Aceita", en: "Accepted" },
  duplicate: { tone: "neutral", icon: "≡", pt: "Duplicada", en: "Duplicate" },
  unverifiable: { tone: "warn", icon: "?", pt: "Não verificável", en: "Unverifiable" },
  irrelevant: { tone: "warn", icon: "∅", pt: "Irrelevante", en: "Irrelevant" },
  no_information: { tone: "warn", icon: "∅", pt: "Sem informação", en: "No information" },
  manipulation: { tone: "bad", icon: "✕", pt: "Manipulação", en: "Manipulation" },
  queued: { tone: "neutral", icon: "…", pt: "Na fila", en: "Queued" },
  judging: { tone: "neutral", icon: "…", pt: "Em julgamento", en: "Judging" },
  rejected: { tone: "bad", icon: "✕", pt: "Rejeitada", en: "Rejected" },
};

function badge(verdict: string): string {
  const v = VERDICTS[verdict] ?? {
    tone: "neutral" as const,
    icon: "•",
    pt: escapeHtml(verdict),
    en: escapeHtml(verdict),
  };
  return `<span class="badge ${v.tone}"><span aria-hidden="true">${v.icon}</span> ${t(v.pt, v.en)}</span>`;
}

const fmtUsdc = (n: number): string => n.toFixed(2);
const dirLabel = (d: Direction | undefined): string =>
  d === undefined ? "—" : d === "yes" ? t("Sim", "Yes") : t("Não", "No");

function tile(
  labelPt: string,
  labelEn: string,
  value: string,
  notePt: string,
  noteEn: string,
): string {
  return `<div class="tile"><div class="tile-label">${t(labelPt, labelEn)}</div><div class="tile-value">${value}</div><div class="tile-note">${t(notePt, noteEn)}</div></div>`;
}

function progress(value: number, max: number): string {
  const pct = Math.min(100, Math.round((value / max) * 100));
  return `<div class="meter" role="img" aria-label="${value} / ${max}"><div style="width:${pct}%"></div></div>`;
}

/** Escapes text and turns blank-line-separated blocks into paragraphs; "**x**" becomes bold. */
const paragraphs = (text: string): string =>
  text
    .split(/\n\s*\n/)
    .map((p) => `<p>${escapeHtml(p.trim()).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</p>`)
    .join("");

/**
 * Filter chips for the table that follows. Each chip shows rows whose data-f
 * contains its key; "Todos" shows every row. Counts are filled in by the page script.
 */
function filterBar(chips: [key: string, pt: string, en: string][]): string {
  const button = (key: string, label: string): string =>
    `<button type="button" class="chip${key === "" ? " on" : ""}" data-key="${key}" aria-pressed="${key === "" ? "true" : "false"}">${label} <span class="count"></span></button>`;
  return `<div class="filters" role="group" aria-label="Filtros">${button("", t("Todos", "All"))}${chips
    .map(([key, pt, en]) => button(key, t(pt, en)))
    .join("")}</div>`;
}

/** "09-odds-stale.json" -> "09". */
const feedbackNumber = (file: string): string => /(\d+)-[^/\\]*$/.exec(file)?.[1] ?? file;

/** A button that copies an approval line; the user still has to paste and send it. */
function approveButton(line: string, label?: string): string {
  const text = escapeHtml(line);
  return `<button type="button" class="copy-btn" data-copy="${text}">${label ?? t("Copiar aprovação", "Copy approval")}</button> <code class="copy-line">${text}</code>`;
}

function renderFeedback(items: FeedbackStatus[]): string {
  const sent = items.filter((f) => f.sent !== null).length;
  const newestFirst = [...items].sort(
    (a, b) => Number(feedbackNumber(b.file)) - Number(feedbackNumber(a.file)),
  );
  const rows = newestFirst
    .map(
      (f) => `<tr data-f="${f.sent ? "sent" : "pending"}">
      <td class="num">${escapeHtml(feedbackNumber(f.file))}</td>
      <td>${escapeHtml(f.title)}${
        f.explain
          ? `<details class="explain"><summary>${t("Explicação simples", "Plain explanation")}</summary>${t(paragraphs(f.explain.pt), paragraphs(f.explain.en))}</details>`
          : ""
      }</td>
      <td class="nowrap"><code>${escapeHtml(f.area)}</code></td>
      <td>${
        f.sent
          ? `<span class="badge good"><span aria-hidden="true">✓</span> ${t("Enviado", "Sent")}</span> <span class="muted">${formatLocal(f.sent.createdAt)}</span>`
          : `<span class="badge warn"><span aria-hidden="true">…</span> ${t("Pendente", "Pending")}</span>`
      }</td>
      <td>${f.sent ? `<code class="muted">${escapeHtml(f.sent.id)}</code>` : approveButton(`aprovo feedback ${feedbackNumber(f.file)}`)}</td>
    </tr>`,
    )
    .join("");
  const pending = items.filter((f) => f.sent === null).map((f) => feedbackNumber(f.file));
  const all =
    pending.length > 1
      ? `<p>${approveButton(`aprovo feedback ${pending.join(" ")}`, t("Copiar aprovação de todos os pendentes", "Copy approval for all pending"))}</p>`
      : "";
  return `<section id="feedback">
  <h2>${t("Relatos de feedback para a Delphi", "Feedback reports to Delphi")} <small class="muted">${sent} / ${items.length} ${t("enviados", "sent")}</small></h2>
  <p class="muted">${t(
    "Vão pela API oficial de feedback direto para a equipe da Delphi/Gensyn, privados e ligados à sua carteira. Os 5 relatos mais úteis da competição ganham US$ 250 cada. Para aprovar um pendente, toque no botão: ele copia a frase “aprovo feedback &lt;NN&gt;”; cole no app do Claude e envie. O botão só copia o texto: nada sai sem a sua mensagem.",
    "They go through the official feedback API straight to the Delphi/Gensyn team, privately and tied to your wallet. The 5 most useful entries of the competition win US$250 each. To approve a pending one, tap the button: it copies the line “aprovo feedback &lt;NN&gt;”; paste it in the Claude app and send. The button only copies text: nothing goes out without your message.",
  )}</p>
  ${all}
  ${filterBar([
    ["sent", "Enviados", "Sent"],
    ["pending", "Pendentes", "Pending"],
  ])}
  <div class="table-wrap"><table>
    <thead><tr><th class="num">#</th><th>${t("Relato", "Report")}</th><th>${t("Área", "Area")}</th><th>Status</th><th>${t("Aprovar / ID", "Approve / ID")}</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="5" class="muted">${t("Nenhum relato preparado.", "No reports drafted.")}</td></tr>`}</tbody>
  </table></div>
</section>`;
}

const TABS: { id: string; pt: string; en: string }[] = [
  { id: "agenda", pt: "Agenda", en: "Agenda" },
  { id: "progress", pt: "Progresso", en: "Progress" },
  { id: "submissions", pt: "Submissões", en: "Submissions" },
  { id: "feedback", pt: "Feedback", en: "Feedback" },
  { id: "markets", pt: "Mercados", en: "Markets" },
  { id: "rules", pt: "Como funciona", en: "How it works" },
];

/** Sticky navigation: section tabs with counts, the user's next action and the language toggle. */
function renderNav(
  input: DashboardInput,
  s: Summary,
  openMarkets: number,
  agenda: AgendaEntry[],
): string {
  const feedback = input.feedback ?? [];
  const counts: Record<string, string> = {
    progress: `${s.judged}/${PRIZE_MIN_JUDGED}`,
    submissions: String(s.total),
    feedback: `${feedback.filter((f) => f.sent !== null).length}/${feedback.length}`,
    markets: String(openMarkets),
  };
  const tabs = TABS.map(
    (tab) =>
      `<a href="#${tab.id}" data-tab="${tab.id}">${t(tab.pt, tab.en)}${
        counts[tab.id] === undefined ? "" : ` <span class="count">${counts[tab.id]}</span>`
      }</a>`,
  ).join("");

  // The user's earliest unfinished task that is not more than an hour overdue.
  const horizon = input.generatedAt.getTime() - 3_600_000;
  const next = agenda.find((e) => e.kind === "you" && !e.done && Date.parse(e.at) >= horizon);
  const nextHtml = next
    ? `<a class="next-action" href="#agenda"><span class="next-label">${t("Sua próxima ação", "Your next action")}</span> <b>${formatLocal(next.at)}</b> <span class="next-text">${next.html}</span></a>`
    : "";

  return `<div class="navbar"><nav aria-label="${"Sections"}">
  <div class="tabs">${tabs}</div>
  <div class="nav-right">${nextHtml}<button type="button" id="lang" aria-label="Language">EN</button></div>
</nav></div>`;
}

export function renderDashboard(input: DashboardInput): string {
  const s = summarize(input);
  const byAddress = new Map(input.markets.map((m) => [m.address.toLowerCase(), m]));
  const question = (address: string): string =>
    escapeHtml(byAddress.get(address.toLowerCase())?.question ?? address);
  const standing = (input.limits?.["standing"] ?? null) as { tier?: string } | null;
  const tier = standing?.tier ?? "—";
  const leftThisHour = input.limits?.["submitsLeftThisHour"];
  const perHour = input.limits?.["submitsPerHour"];

  const tiles = [
    tile(
      "USDC ganho (julgamento)",
      "USDC earned (judgment)",
      fmtUsdc(s.judgementUsdc),
      "bounties já fixados",
      "bounties fixed so far",
    ),
    tile(
      "Máximo na liquidação",
      "Settlement ceiling",
      fmtUsdc(s.settlementUpToUsdc),
      "teto, não valor garantido",
      "a ceiling, not an amount owed",
    ),
    tile(
      "Submissões julgadas",
      "Judged submissions",
      `${s.judged}<small> / ${PRIZE_MIN_JUDGED}</small>${progress(s.judged, PRIZE_MIN_JUDGED)}`,
      `mínimo para o prêmio · ${s.total} enviadas`,
      `prize minimum · ${s.total} sent`,
    ),
    tile(
      "Mercados julgados",
      "Markets judged",
      `${s.judgedMarkets}<small> / ${PRIZE_MIN_MARKETS}</small>${progress(s.judgedMarkets, PRIZE_MIN_MARKETS)}`,
      "mínimo para o prêmio",
      "prize minimum",
    ),
    tile(
      "Nível da conta",
      "Account tier",
      escapeHtml(tier),
      `${leftThisHour ?? "—"}/${perHour ?? "—"} envios restantes nesta hora`,
      `${leftThisHour ?? "—"}/${perHour ?? "—"} submissions left this hour`,
    ),
  ].join("");

  const subRows = input.submissions
    .flatMap((sub) =>
      sub.markets.map((line) => {
        const verdict = line.verdict ?? sub.status;
        const kind =
          usdc(line.bounty?.amount) > 0
            ? "paid"
            : verdict === "accepted"
              ? "zero"
              : verdict === "duplicate"
                ? "duplicate"
                : "other";
        return `<tr data-f="${kind}">
          <td class="num nowrap">${formatLocal(sub.createdAt)}</td>
          <td>${question(line.marketAddress)}</td>
          <td>${dirLabel(input.directions[line.marketAddress.toLowerCase()])}</td>
          <td>${badge(verdict)}</td>
          <td class="num">${fmtUsdc(usdc(line.bounty?.amount))}</td>
          <td class="num">${fmtUsdc(usdc(line.settlementUpTo))}</td>
          <td class="muted">${escapeHtml(line.zeroPayReason ?? line.reason ?? "")}</td>
        </tr>`;
      }),
    )
    .join("");

  const submitted = new Set(
    input.submissions.flatMap((x) => x.markets.map((l) => l.marketAddress.toLowerCase())),
  );
  const ranked = rankMarkets(input.markets, input.generatedAt);
  const draftByMarket = new Map(input.drafts.map((d) => [d.market.toLowerCase(), d]));
  const marketRows = ranked
    .map(({ market: m, hoursToCutoff, score }) => {
      const key = m.address.toLowerCase();
      const ours = submitted.has(key)
        ? `<span class="badge neutral">${t("Enviado", "Submitted")}</span>`
        : draftByMarket.has(key)
          ? `<span class="badge warn">${t("Rascunho", "Draft")}</span>`
          : "";
      const left = usdc(m.potsRemaining.judgement);
      const total = usdc(m.pots.judgement) || 1;
      const tags = [
        submitted.has(key) ? "mine" : draftByMarket.has(key) ? "draft" : "free",
        hoursToCutoff <= 24 ? "soon" : "",
        m.odds.yes >= 0.3 && m.odds.yes <= 0.7 ? "split" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<tr data-f="${tags}">
        <td class="num nowrap">${formatLocal(m.evidenceCutoffAt)}<br><small class="muted">${t("em", "in")} ${hoursToCutoff.toFixed(1)} h</small></td>
        <td><a href="${escapeHtml(m.delphiUrl)}" target="_blank" rel="noopener">${escapeHtml(m.question)}</a></td>
        <td class="num">${(m.odds.yes * 100).toFixed(0)}%</td>
        <td class="num" title="${fmtUsdc(left)} / ${fmtUsdc(total)} USDC">${fmtUsdc(left)}${progress(left, total)}</td>
        <td class="num">${score.toFixed(1)}</td>
        <td>${ours}</td>
      </tr>`;
    })
    .join("");

  const generated = `${formatLocal(input.generatedAt.toISOString())} (${ZONE_LABEL})`;
  const agendaEntries = buildAgenda(input, submitted, draftByMarket);
  const agenda = renderAgenda(agendaEntries, input.generatedAt);
  const nav = renderNav(input, s, ranked.length, agendaEntries);

  return `<!DOCTYPE html>
<html lang="pt-BR" data-lang="pt">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Delphi Evidence Miner — Dashboard</title>
<meta name="claude:search" content="A bilingual (Portuguese and English) dashboard for an evidence-mining agent in a prediction-market competition. It shows prize progress, an agenda of checks and cutoffs, submissions with verdicts, feedback reports and open markets, plus a plain-language guide to how the competition pays.">
<style>${CSS}</style>
</head>
<body>
<header>
  <h1>Delphi Evidence Miner</h1>
  <p class="muted">${t("Painel da competição", "Competition dashboard")} · ${t("gerado em", "generated")} ${generated} · ${t("encerra em", "closes")} ${formatLocal(COMPETITION_CLOSE)} (${ZONE_LABEL})</p>
</header>
${nav}
<main>
${agenda}

<section id="progress">
  <h2>${t("Progresso", "Progress")}</h2>
  <div class="tiles">${tiles}</div>
</section>

<section id="submissions">
  <h2>${t("Submissões", "Submissions")}</h2>
  ${filterBar([
    ["paid", "Pagos", "Paid"],
    ["zero", "Aceitos sem bounty", "Accepted, no bounty"],
    ["duplicate", "Duplicatas", "Duplicates"],
    ["other", "Outros", "Other"],
  ])}
  <div class="table-wrap"><table>
    <thead><tr>
      <th>${t("Quando", "When")} (${ZONE_LABEL})</th><th>${t("Mercado", "Market")}</th><th>${t("Lado", "Side")}</th>
      <th>${t("Veredito", "Verdict")}</th><th class="num">${t("Bounty", "Bounty")}</th>
      <th class="num">${t("Liquidação até", "Settlement up to")}</th><th>${t("Motivo", "Reason")}</th>
    </tr></thead>
    <tbody>${subRows || `<tr><td colspan="7" class="muted">${t("Nenhuma submissão ainda.", "No submissions yet.")}</td></tr>`}</tbody>
  </table></div>
</section>

${renderFeedback(input.feedback ?? [])}

<section id="markets">
  <h2>${t("Mercados abertos para evidência", "Markets open for evidence")}</h2>
  <p class="muted">${t(
    "Ordenados pelo prazo de evidência. <b>Pote restante</b>: quanto do pote de julgamento (20 USDC) ainda não foi pago; um pote cheio indica que ninguém ganhou ali ainda. <b>Score</b>: valor esperado aproximado de uma primeira submissão forte.",
    "Sorted by evidence cutoff. <b>Pot left</b>: how much of the 20 USDC judgment pot is still unpaid; a full pot means nobody has earned there yet. <b>Score</b>: rough expected value of a strong first submission.",
  )}</p>
  ${filterBar([
    ["free", "Sem envio nosso", "Not sent by us"],
    ["mine", "Já enviados", "Already sent"],
    ["soon", "Prazo em até 24 h", "Cutoff within 24 h"],
    ["split", "Divididos (30–70%)", "Split (30–70%)"],
  ])}
  <div class="table-wrap"><table>
    <thead><tr>
      <th>${t("Prazo", "Cutoff")} (${ZONE_LABEL})</th><th>${t("Pergunta", "Question")}</th><th class="num">${t("Sim", "Yes")}</th>
      <th class="num">${t("Pote restante", "Pot left")}</th><th class="num">Score</th><th>${t("Nós", "Us")}</th>
    </tr></thead>
    <tbody>${marketRows}</tbody>
  </table></div>
</section>

${rulesSection(s, input.lessons ?? [])}
</main>
<button type="button" id="top-btn" aria-label="Top">↑</button>
<script>
(() => {
  const root = document.documentElement, btn = document.getElementById("lang");
  // On phones each table row becomes a card; every cell gets its column name, in the current language.
  const label = (l) => document.querySelectorAll(".table-wrap table").forEach((tb) => {
    const heads = [...tb.querySelectorAll("thead th")].map((th) => {
      const c = th.cloneNode(true);
      c.querySelectorAll(l === "pt" ? ".l-en" : ".l-pt").forEach((x) => x.remove());
      return c.textContent.trim();
    });
    tb.querySelectorAll("tbody tr").forEach((tr) => {
      let i = 0;
      for (const td of tr.children) { td.dataset.l = td.colSpan > 1 ? "" : heads[i] || ""; i += td.colSpan || 1; }
    });
  });
  const set = (l) => { label(l); root.dataset.lang = l; root.lang = l === "pt" ? "pt-BR" : "en"; btn.textContent = l === "pt" ? "EN" : "PT"; try { localStorage.setItem("lang", l); } catch {} };
  let saved = null; try { saved = localStorage.getItem("lang"); } catch {}
  set(saved || "pt");
  btn.addEventListener("click", () => set(root.dataset.lang === "pt" ? "en" : "pt"));
  const links = new Map([...document.querySelectorAll(".tabs a")].map((a) => [a.dataset.tab, a]));
  const activate = (id) => links.forEach((a, key) => { a.classList.toggle("active", key === id); if (key === id) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
  const spy = new IntersectionObserver((entries) => {
    const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    if (visible[0]) activate(visible[0].target.id);
  }, { rootMargin: "-80px 0px -60% 0px" });
  document.querySelectorAll("main > section[id]").forEach((sec) => spy.observe(sec));
  const topBtn = document.getElementById("top-btn");
  addEventListener("scroll", () => topBtn.classList.toggle("show", scrollY > 600), { passive: true });
  topBtn.addEventListener("click", () => scrollTo({ top: 0, behavior: "smooth" }));
  document.querySelectorAll(".copy-btn").forEach((b) => b.addEventListener("click", async () => {
    const text = b.dataset.copy;
    const label = b.textContent;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch {}
      ta.remove();
    }
    b.textContent = ok ? (root.dataset.lang === "en" ? "Copied ✓" : "Copiado ✓") : (root.dataset.lang === "en" ? "Copy the text beside" : "Copie o texto ao lado");
    setTimeout(() => { b.textContent = label; }, 2500);
  }));
  // Tables with more than 10 visible rows scroll inside a fixed height, header pinned.
  const fit = (wrap) => {
    const shown = [...wrap.querySelectorAll("tbody tr")].filter((tr) => !tr.hidden).length;
    wrap.classList.toggle("scroll", shown > 10);
  };
  document.querySelectorAll(".table-wrap").forEach(fit);
  // Filter chips: each one shows the rows whose data-f holds its key.
  document.querySelectorAll(".filters").forEach((bar) => {
    let wrap = bar.nextElementSibling;
    while (wrap && !wrap.classList.contains("table-wrap")) wrap = wrap.nextElementSibling;
    if (!wrap) return;
    const rows = [...wrap.querySelectorAll("tbody tr[data-f]")];
    const has = (tr, key) => key === "" || tr.dataset.f.split(" ").includes(key);
    const chips = [...bar.querySelectorAll(".chip")];
    chips.forEach((c) => {
      const n = rows.filter((tr) => has(tr, c.dataset.key)).length;
      c.querySelector(".count").textContent = n;
      if (n === 0 && c.dataset.key !== "") c.disabled = true;
      c.addEventListener("click", () => {
        chips.forEach((o) => { o.classList.toggle("on", o === c); o.setAttribute("aria-pressed", o === c ? "true" : "false"); });
        rows.forEach((tr) => { tr.hidden = !has(tr, c.dataset.key); });
        wrap.scrollTop = 0;
        fit(wrap);
      });
    });
  });
})();
</script>
</body>
</html>`;
}

const CSS = `
:root { --bg:#f7f7f5; --surface:#fff; --text:#1d1d1f; --muted:#6b6b70; --line:#e4e4e0; --accent:#2f6fde;
  --good:#1e7a46; --good-bg:#e5f4ea; --warn:#8a5a00; --warn-bg:#fdf1d8; --bad:#b42318; --bad-bg:#fde7e4; --neutral:#4b5563; --neutral-bg:#eef0f3; }
@media (prefers-color-scheme: dark) { :root { --bg:#111214; --surface:#1a1b1e; --text:#ececee; --muted:#9a9aa2; --line:#2c2d31; --accent:#7aa7ff;
  --good:#5fd08f; --good-bg:#16301f; --warn:#f0b54a; --warn-bg:#33270f; --bad:#ff8a7a; --bad-bg:#3a1915; --neutral:#c3c7cf; --neutral-bg:#26282d; } }
/* The Claude viewer may force a theme with data-theme on the root. */
:root[data-theme="light"] { color-scheme:light; --bg:#f7f7f5; --surface:#fff; --text:#1d1d1f; --muted:#6b6b70; --line:#e4e4e0; --accent:#2f6fde;
  --good:#1e7a46; --good-bg:#e5f4ea; --warn:#8a5a00; --warn-bg:#fdf1d8; --bad:#b42318; --bad-bg:#fde7e4; --neutral:#4b5563; --neutral-bg:#eef0f3; }
:root[data-theme="dark"] { color-scheme:dark; --bg:#111214; --surface:#1a1b1e; --text:#ececee; --muted:#9a9aa2; --line:#2c2d31; --accent:#7aa7ff;
  --good:#5fd08f; --good-bg:#16301f; --warn:#f0b54a; --warn-bg:#33270f; --bad:#ff8a7a; --bad-bg:#3a1915; --neutral:#c3c7cf; --neutral-bg:#26282d; }
* { box-sizing:border-box; }
body { margin:0; overflow-x:clip; font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); }
html[data-lang="pt"] .l-en, html[data-lang="en"] .l-pt { display:none; }
header { padding:28px 32px 12px; max-width:1200px; margin:0 auto; }
header p { margin:6px 0 0; }
h1 { margin:0; font-size:26px; letter-spacing:-0.01em; }
h2 { font-size:19px; margin:0 0 12px; }
h3 { font-size:16px; margin:22px 0 6px; }
.navbar { position:sticky; top:0; z-index:5; background:color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter:blur(8px); border-bottom:1px solid var(--line); }
.navbar nav { max-width:1200px; margin:0 auto; padding:8px 32px; display:flex; align-items:center; justify-content:space-between; gap:16px; }
.tabs { display:flex; gap:4px; overflow-x:auto; scrollbar-width:none; }
.tabs::-webkit-scrollbar { display:none; }
.tabs { flex:1 1 auto; min-width:0; }
.tabs a { flex:none; display:inline-flex; align-items:center; gap:6px; white-space:nowrap; color:var(--muted); text-decoration:none; font-weight:550; font-size:14px; padding:7px 12px; border-radius:999px; transition:background .15s,color .15s; }
.tabs a:hover { color:var(--text); background:var(--neutral-bg); }
.tabs a.active { color:var(--accent); background:color-mix(in srgb, var(--accent) 12%, transparent); }
.tabs .count { font-size:11px; font-weight:700; font-variant-numeric:tabular-nums; padding:1px 7px; border-radius:999px; background:var(--neutral-bg); color:var(--neutral); }
.tabs a.active .count { background:var(--accent); color:#fff; }
.nav-right { flex:0 1 auto; display:flex; align-items:center; gap:10px; min-width:0; }
.next-action { display:flex; align-items:baseline; gap:6px; max-width:340px; min-width:0; text-decoration:none; color:var(--text); background:color-mix(in srgb, var(--accent) 8%, var(--surface)); border:1px solid color-mix(in srgb, var(--accent) 35%, transparent); border-radius:10px; padding:5px 10px; font-size:13px; }
.next-action:hover { border-color:var(--accent); }
.next-action b { white-space:nowrap; }
.next-label { color:var(--accent); font-weight:700; font-size:11px; text-transform:uppercase; letter-spacing:.04em; white-space:nowrap; }
.next-text { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
.next-text .decide { display:none; }
section { scroll-margin-top:72px; }
#top-btn { position:fixed; right:20px; bottom:20px; width:40px; height:40px; border-radius:50%; padding:0; box-shadow:0 2px 10px rgba(0,0,0,.12); opacity:0; pointer-events:none; transition:opacity .2s; }
#top-btn.show { opacity:1; pointer-events:auto; }
.copy-btn { min-height:36px; font-weight:600; }
.filters { display:flex; flex-wrap:wrap; gap:8px; margin:0 0 10px; }
.chip { min-height:36px; padding:4px 12px; border-radius:999px; border:1px solid var(--line); background:var(--surface); color:var(--text); font-size:13px; cursor:pointer; }
.chip .count { color:var(--muted); font-variant-numeric:tabular-nums; margin-left:2px; }
.chip.on { background:var(--accent); border-color:var(--accent); color:#fff; }
.chip.on .count { color:inherit; opacity:.85; }
.chip:disabled { opacity:.45; cursor:default; }
.table-wrap.scroll { max-height:min(560px, 70vh); overflow:auto; overscroll-behavior:contain; }
.table-wrap.scroll thead th { position:sticky; top:0; z-index:1; background:var(--surface); box-shadow:inset 0 -1px 0 var(--line); }
tr[hidden] { display:none !important; }
.copy-line { display:inline-block; margin-top:4px; user-select:all; }
@media (max-width:900px) { .next-action { display:none; } }
main { max-width:1200px; margin:0 auto; padding:8px 32px 64px; }
section { margin-top:32px; }
.muted { color:var(--muted); }
button { font:inherit; background:var(--surface); color:var(--text); border:1px solid var(--line); border-radius:8px; padding:6px 14px; cursor:pointer; }
.tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr)); gap:12px; }
.tile { background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:16px; }
.tile-label { color:var(--muted); font-size:13px; }
.tile-value { font-size:28px; font-weight:650; font-variant-numeric:tabular-nums; margin:4px 0; }
.tile-value small { font-size:15px; color:var(--muted); font-weight:500; }
.tile-note { color:var(--muted); font-size:12px; }
.meter { height:6px; border-radius:4px; background:var(--line); overflow:hidden; margin-top:6px; min-width:60px; }
.meter > div { height:100%; background:var(--accent); border-radius:4px; }
.nowrap { white-space:nowrap; }
.table-wrap { overflow-x:auto; background:var(--surface); border:1px solid var(--line); border-radius:12px; }
table { width:100%; border-collapse:collapse; font-size:14px; }
th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--line); vertical-align:top; }
th { color:var(--muted); font-weight:600; font-size:12px; text-transform:uppercase; letter-spacing:0.03em; }
tr:last-child td { border-bottom:none; }
td.num, th.num { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
td a { color:var(--text); text-decoration:none; } td a:hover { color:var(--accent); text-decoration:underline; }
.badge { display:inline-block; padding:2px 9px; border-radius:999px; font-size:12px; font-weight:600; white-space:nowrap; }
.badge.good { color:var(--good); background:var(--good-bg); } .badge.warn { color:var(--warn); background:var(--warn-bg); }
.badge.bad { color:var(--bad); background:var(--bad-bg); } .badge.neutral { color:var(--neutral); background:var(--neutral-bg); }
.cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr)); gap:12px; }
.card { background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:18px 20px; }
.card h3 { margin-top:0; }
.card p, .card li { color:var(--text); }
.card ul, .card ol { padding-left:20px; margin:6px 0; }
.flow { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr)); gap:10px; counter-reset:step; }
.flow div { background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:14px; }
.flow b { display:block; margin-bottom:4px; }
ol.agenda { list-style:none; margin:0 0 8px; padding:0; background:var(--surface); border:1px solid var(--line); border-radius:12px; overflow:hidden; }
ol.agenda li { display:grid; grid-template-columns:56px 84px minmax(0,1fr); gap:12px; align-items:baseline; padding:9px 14px; border-bottom:1px solid var(--line); }
ol.agenda li:last-child { border-bottom:none; }
ol.agenda time { font-variant-numeric:tabular-nums; font-weight:650; }
ol.agenda li.cutoff { font-size:13px; color:var(--muted); }
ol.agenda li.cutoff time { font-weight:500; }
ol.agenda li.you { background:color-mix(in srgb, var(--accent) 7%, transparent); }
ol.agenda li.milestone { font-weight:600; }
ol.agenda li.past { opacity:.45; }
ol.agenda .decide { display:block; font-size:12px; margin-top:2px; color:var(--text); }
details.explain { margin-top:6px; }
details.explain summary { cursor:pointer; color:var(--accent); font-size:13px; font-weight:600; }
details.explain p { margin:6px 0; font-size:14px; max-width:70ch; }
ul.legend { list-style:none; padding:0; margin:6px 0 10px; display:grid; gap:6px; }
ul.legend li { display:flex; gap:10px; align-items:baseline; }
ul.legend .owner { flex:0 0 auto; min-width:96px; }
h2 small { font-size:14px; font-weight:500; margin-left:8px; }
code { font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-size:12.5px; }
.owner { font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.04em; padding:2px 8px; border-radius:999px; text-align:center; }
.owner.you { color:#fff; background:var(--accent); }
.owner.claude { color:var(--neutral); background:var(--neutral-bg); }
.owner.milestone { color:var(--good); background:var(--good-bg); }
.owner.cutoff { color:var(--warn); background:var(--warn-bg); }
@media (max-width:640px) { ol.agenda li { grid-template-columns:48px minmax(0,1fr); justify-items:start; } ol.agenda li .what { grid-column:1 / -1; } }
ol.story { list-style:none; counter-reset:story; margin:0 0 20px; padding:0; display:grid; gap:10px; }
ol.story li { counter-increment:story; position:relative; background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:14px 18px 12px 58px; }
ol.story li::before { content:counter(story); position:absolute; left:16px; top:14px; width:28px; height:28px; border-radius:50%; display:grid; place-items:center; background:var(--accent); color:#fff; font-weight:700; }
ol.story h4, .takeaway h4 { margin:2px 0 6px; font-size:16px; }
ol.story p { margin:4px 0; }
.analogy { background:var(--warn-bg); border-radius:8px; padding:6px 10px; }
.example { color:var(--muted); font-size:14px; }
.takeaway { border-left:4px solid var(--accent); margin-bottom:20px; }
.flow div::before { counter-increment:step; content:counter(step); display:inline-grid; place-items:center; width:22px; height:22px; border-radius:50%; background:var(--accent); color:#fff; font-size:12px; font-weight:700; margin-bottom:6px; }
dl { display:grid; grid-template-columns:max-content 1fr; gap:6px 16px; margin:0; }
dt { font-weight:600; } dd { margin:0; color:var(--text); }
@media (max-width:640px) { header, .navbar nav, main { padding-left:16px; padding-right:16px; } dl { grid-template-columns:1fr; } }
code, td a, .next-text { overflow-wrap:anywhere; }
@media (max-width:640px) {
  body { font-size:16px; }
  h1 { font-size:22px; }
  .navbar nav { gap:8px; }
  .nav-right { flex:none; }
  .tabs a { min-height:44px; padding:8px 10px; }
  button { min-height:44px; }
  .tile-value { font-size:24px; }
  .card { padding:14px 16px; }
  ol.story li { padding:12px 14px 12px 50px; }
  ol.story li::before { left:12px; }
  .table-wrap { overflow:visible; background:none; border:0; border-radius:0; }
  .table-wrap table, .table-wrap tbody, .table-wrap tr, .table-wrap td { display:block; width:100%; }
  .table-wrap thead { display:none; }
  .table-wrap tr { background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:10px 14px; margin-bottom:10px; }
  .table-wrap td { display:flow-root; border:0; padding:3px 0 3px 120px; text-align:left; white-space:normal; font-size:14px; }
  .table-wrap td::before { content:attr(data-l); float:left; width:110px; margin-left:-120px; color:var(--muted); font-size:12px; font-weight:600; line-height:1.4; }
  .table-wrap td[data-l=""] { padding-left:0; }
  .table-wrap td:empty { display:none; }
}
`;

/** One step of the plain-language walkthrough: what happens, an analogy and a concrete example. */
const step = (
  titlePt: string,
  titleEn: string,
  whatPt: string,
  whatEn: string,
  analogyPt: string,
  analogyEn: string,
  examplePt: string,
  exampleEn: string,
): string => `
  <li>
    <h4>${t(titlePt, titleEn)}</h4>
    <p>${t(whatPt, whatEn)}</p>
    <p class="analogy"><span aria-hidden="true">💡</span> ${t(analogyPt, analogyEn)}</p>
    <p class="example"><b>${t("Exemplo", "Example")}:</b> ${t(examplePt, exampleEn)}</p>
  </li>`;

/** Lessons from this run, updated as the competition goes on. Private data, rendered only locally. */
const lessonsCard = (lessons: Bilingual[]): string =>
  lessons.length === 0
    ? ""
    : `<div class="card takeaway">
  <h4>${t("O que aprendemos até agora", "What we have learned so far")}</h4>
  ${lessons.map((l) => t(paragraphs(l.pt), paragraphs(l.en))).join("\n  ")}
</div>`;

/** Where we stand against the prize minimum, from the live summary. */
const progressPt = (s: Summary): string => {
  const missing = Math.max(0, PRIZE_MIN_JUDGED - s.judged);
  const marketsOk = s.judgedMarkets >= PRIZE_MIN_MARKETS;
  return `Hoje temos ${s.judged} submissões julgadas em ${s.judgedMarkets} mercados. ${
    missing > 0
      ? `Faltam ${missing} para o mínimo do prêmio`
      : "O mínimo de submissões do prêmio foi atingido"
  }, e a exigência de 3 mercados ${marketsOk ? "já está cumprida" : "ainda não foi cumprida"}.`;
};

const progressEn = (s: Summary): string => {
  const missing = Math.max(0, PRIZE_MIN_JUDGED - s.judged);
  const marketsOk = s.judgedMarkets >= PRIZE_MIN_MARKETS;
  return `Today we have ${s.judged} judged submissions across ${s.judgedMarkets} markets: ${
    missing > 0 ? `${missing} more to reach the prize minimum` : "the prize minimum is reached"
  }, and the 3-market requirement is ${marketsOk ? "already met" : "not met yet"}.`;
};

const story = (s: Summary): string => `
<h3>${t("A sequência, passo a passo (com analogias)", "The sequence, step by step (with analogies)")}</h3>
<p class="muted">${t(
  "Pense na Delphi como uma <b>redação de jornal</b> que precisa prever o futuro. Ela tem um analista (o forecaster), um checador de fatos (o juiz) e paga repórteres freelancers (nós) por furos de reportagem.",
  "Think of Delphi as a <b>newsroom</b> that has to predict the future. It has an analyst (the forecaster), a fact-checker (the judge), and it pays freelance reporters (us) for scoops.",
)}</p>
<ol class="story">
${step(
  "A pergunta é criada",
  "A question is created",
  "A Delphi abre um mercado com uma pergunta de sim ou não, um prazo e um critério de resolução exato, que define o que conta como “Sim”.",
  "Delphi opens a market with a yes/no question, a deadline and exact resolution criteria that define what counts as “Yes”.",
  "É como a pauta do dia na redação: “O Senado aprova o projeto amanhã?”",
  "Like the day's assignment in the newsroom: “Will the Senate pass the bill tomorrow?”",
  "“O Senado aprova o PL 2.331 até 09/12 às 23:59 de Brasília?” Comissão, pedido de urgência ou entrar na pauta não contam. Só a votação em plenário conta.",
  "“Will the Senate pass bill PL 2.331 by Dec 9, 23:59 Brasília?” Committee approval, urgency requests or agenda inclusion don't count; only the plenary vote does.",
)}
${step(
  "O forecaster dá um palpite",
  "The forecaster makes a call",
  "A IA da Delphi lê as fontes públicas e estima uma probabilidade. Ela nunca nos mostra esse número. O que vemos é o preço do mercado (por exemplo, 49% para “Sim”), que é parecido.",
  "Delphi's AI reads the public sources and estimates a probability. It never shows us that number; what we see is the market price (e.g. 49% Yes), which is similar.",
  "É o meteorologista dizendo “49% de chance de chuva”, com base no que ele já sabe.",
  "It's the weather forecaster saying “49% chance of rain”, based on what they already know.",
  "Senado: 49%. Kubernetes rc.1: 78%. Vietnã: 61%.",
  "Senate: 49%. Kubernetes rc.1: 78%. Vietnam: 61%.",
)}
${step(
  "Nós trazemos uma evidência",
  "We bring a piece of evidence",
  "Enviamos uma nota curta com <b>um fato</b>, a <b>fonte com data</b>, o <b>critério</b> que ele afeta e, se for o caso, a <b>conta</b>. No máximo 3 itens (nota, links e arquivos) e até 3 envios por mercado.",
  "We send a short note with <b>one fact</b>, its <b>dated source</b>, the <b>criterion</b> it bears on and, if needed, the <b>calculation</b>. At most 3 items (note, links, files) and up to 3 submissions per market.",
  "É o repórter chegando à redação com um furo: “Saiu agora no diário oficial…”.",
  "It's the reporter walking into the newsroom with a scoop: “It just came out in the official gazette…”.",
  "Brighton: “O relatório oficial do Gabinete não recomenda seguir com a obra e diz que ela não é financeiramente viável (itens 4.4 e 6.1)”, com o PDF anexado.",
  "Brighton: “The Cabinet's official report does not recommend proceeding and says the scheme is not financially viable (sections 4.4, 6.1)”, with the PDF attached.",
)}
${step(
  "O juiz confere",
  "The judge checks",
  "O juiz verifica se o fato é real, se a fonte confirma o que dissemos e se o fato tem a ver com o critério. Se a nota tentar dar ordens ao juiz ou trouxer números inventados, o veredito é “manipulação”.",
  "The judge checks that the fact is real, that the source backs it up and that it bears on the criteria. If the note tries to instruct the judge or has invented figures, it's “manipulation”.",
  "É o checador de fatos do jornal: confere a fonte antes de publicar.",
  "It's the newspaper's fact-checker: verifies the source before anything is printed.",
  "Se o link exige login ou o site bloqueia robôs, o juiz não consegue ler e o veredito vem “não verificável”. Por isso anexamos o PDF.",
  "If the link needs a login or blocks bots, the judge can't read it and the verdict is “unverifiable”. That's why we attach the PDF.",
)}
${step(
  "O forecaster refaz a conta",
  "The forecaster re-runs the numbers",
  "Ele calcula a probabilidade <b>com</b> e <b>sem</b> a nossa evidência. A diferença é o quanto ela “mexeu”. Se ele já sabia do fato, a diferença é zero e o veredito é “duplicata”.",
  "It computes the probability <b>with</b> and <b>without</b> our evidence. The difference is how much it “moved”. If it already knew the fact, the difference is zero: “duplicate”.",
  "É o meteorologista que vê a sua foto de nuvens escuras e muda de 49% para 70%. Se ele já tinha visto a mesma foto, não muda nada.",
  "It's the weather forecaster who sees your photo of dark clouds and moves from 49% to 70%. If they had already seen the same photo, nothing changes.",
  "Vietnã e Brighton voltaram como duplicata: o forecaster já tinha aquelas informações. Kubernetes foi aceito, mas mexeu pouco: a nossa média histórica (70%) estava perto dos 78% que ele já estimava.",
  "Vietnam and Brighton came back as duplicates: the forecaster already had that information. Kubernetes was accepted but moved it too little: our 70% base rate was close to the 78% it already had.",
)}
${step(
  "Pagamento 1: o bounty de julgamento",
  "Payment 1: the judgment bounty",
  "Se a evidência mexeu além do ruído, paga na hora. Quanto mais mexeu, mais paga, e a direção não importa. Cada mercado tem um pote de cerca de 20 USDC, e uma submissão leva no máximo <b>metade do que sobrou</b>.",
  "If the evidence moved it beyond the noise, it pays right away; more movement, more pay, and direction doesn't matter. Each market has a ~20 USDC pot and one submission takes at most <b>half of what's left</b>.",
  "É uma pizza em que cada pessoa só pode pegar metade do que ainda está na mesa. O primeiro pega 10 fatias, o segundo no máximo 5, o terceiro 2,5. <b>Chegar primeiro vale mais.</b>",
  "It's a pizza where each person may take at most half of what's still on the table: the first takes 10 slices, the second at most 5, the third 2.5. <b>Being first is worth more.</b>",
  "Pote cheio de 20 USDC: um furo forte pode render até 10. Se o pote já caiu para 6, o máximo é 3. O valor aparece primeiro como <b>retido</b> (<code>held</code>) e depois vira <b>pago</b> (<code>paid</code>) ou <b>anulado</b> (<code>voided</code>).",
  "Full 20 USDC pot: a strong scoop can earn up to 10. If the pot is already down to 6, the most is 3. The amount first shows as <b>held</b>, then becomes <b>paid</b> or <b>voided</b>.",
)}
${step(
  "O mercado fecha e o resultado sai",
  "The market closes and the outcome is known",
  "No prazo do mercado, o resultado real é conferido na fonte oficial: o Senado votou ou não votou.",
  "At the market's deadline the real outcome is checked against the official source: the Senate voted or it didn't.",
  "É o jogo de futebol que termina: agora todo mundo sabe o placar.",
  "It's the football match ending: now everyone knows the score.",
  "Se o Senado não votar até 09/12 às 23:59, o resultado é “Não”.",
  "If the Senate doesn't vote by Dec 9 at 23:59, the outcome is “No”.",
)}
${step(
  "Pagamento 2: o bounty de liquidação",
  "Payment 2: the settlement bounty",
  "Se a nossa evidência empurrou a previsão <b>para o lado que aconteceu</b>, recebemos parte do pote de liquidação (cerca de 30 USDC). Se empurrou para o lado errado, não recebemos. A conta é feita por mercado, então mandar evidências dos dois lados se anula.",
  "If our evidence pushed the forecast <b>toward what actually happened</b>, we get a share of the ~30 USDC settlement pot; if it pushed the wrong way, we don't. It's netted per market, so evidence for both sides cancels out.",
  "É como apostar num time: só ganha se ele vencer. E não adianta apostar nos dois times ao mesmo tempo. Por isso a ferramenta <b>trava a direção</b> depois do primeiro envio.",
  "Like backing a team: you only win if it wins, and backing both teams at once is pointless. That's why the tool <b>locks the direction</b> after the first submission.",
  "Mandamos o Vietnã com “Sim”. Se o teto do combustível sair abaixo de 18.680, a evidência teria direito a parte dos 30, mas como ela foi duplicata, não conta.",
  "We sent Vietnam as “Yes”. If the fuel ceiling comes in at or below 18,680, the evidence would share in the 30 pot; but since it was a duplicate, it doesn't count.",
)}
${step(
  "Ranking, prêmio e saúde da conta",
  "Ranking, prizes and account health",
  "O ranking soma tudo o que cada participante ganhou. Para receber prêmio, é preciso ter pelo menos 10 submissões julgadas em 3 mercados ou mais. Muitos envios sem valor rebaixam a conta para Restricted (1 envio por mercado).",
  "The ranking adds up everything each entrant earned. To get a prize you need at least 10 judged submissions across 3+ markets. Too many worthless submissions demote the account to Restricted (1 per market).",
  "É um campeonato de pontos corridos: vale o total. Envios ruins são cartões amarelos: alguns tudo bem, muitos tiram você de campo.",
  "It's a league table: the total is what counts. Poor submissions are yellow cards: a few are fine, too many and you're sent off.",
  progressPt(s),
  progressEn(s),
)}
</ol>
<div class="card takeaway">
  <h4>${t("Resumo em uma frase", "In one sentence")}</h4>
  <p>${t(
    "Ganha quem traz <b>primeiro</b> um <b>fato novo e verificável</b> que o forecaster <b>ainda não sabia</b>, aponta para o <b>lado certo</b> e faz isso em <b>muitos mercados</b>, sem queimar a conta com envios fracos.",
    "The winner brings, <b>first</b>, a <b>new, verifiable fact</b> the forecaster <b>didn't know</b>, points it the <b>right way</b>, does it across <b>many markets</b>, and doesn't burn the account on weak submissions.",
  )}</p>
</div>`;

const rulesSection = (s: Summary, lessons: Bilingual[]): string => `
<section id="rules">
  <h2>${t("Como funciona: as regras do jogo", "How it works: the rules of the game")}</h2>
  ${story(s)}
  ${lessonsCard(lessons)}

  <div class="cards">
    <div class="card">
      <h3>${t("1. Os personagens", "1. The players")}</h3>
      <dl>
        <dt>${t("Mercado", "Market")}</dt><dd>${t("Uma pergunta de sim ou não sobre o mundo real, com prazo e critério de resolução. Ex.: “O Senado aprova o PL X até 09/12?”", "A yes/no question about the real world, with a deadline and resolution criteria. E.g. “Will the Senate pass bill X by Dec 9?”")}</dd>
        <dt>Forecaster</dt><dd>${t("A IA da Delphi que estima a probabilidade de cada mercado. Ela nunca mostra a estimativa para nós.", "Delphi's AI that estimates each market's probability. It never shows us its estimate.")}</dd>
        <dt>${t("Juiz", "Judge")}</dt><dd>${t("Confere se a evidência é verificável e relevante para o critério de resolução e dá o veredito.", "Checks whether the evidence is verifiable and relevant to the resolution criteria, and gives the verdict.")}</dd>
        <dt>${t("Nós", "Us")}</dt><dd>${t("Mineradores de evidência: trazemos fatos novos que melhoram a estimativa do forecaster.", "Evidence miners: we bring new facts that improve the forecaster's estimate.")}</dd>
      </dl>
    </div>

    <div class="card">
      <h3>${t("2. Como se ganha dinheiro", "2. How money is earned")}</h3>
      <p>${t("Cada mercado tem dois potes em USDC:", "Each market has two pots in USDC:")}</p>
      <ul>
        <li>${t("<b>Bounty de julgamento</b> (pote de ~20): pago na hora se a evidência <i>mexe</i> na estimativa do forecaster além do ruído. A direção não importa. Uma submissão leva no máximo <b>50% do que resta</b>, então quem chega primeiro ganha mais.", "<b>Judgment bounty</b> (~20 pot): paid at once if the evidence <i>moves</i> the forecaster beyond the noise floor. Direction doesn't matter. One submission takes at most <b>50% of what is left</b>, so being first pays most.")}</li>
        <li>${t("<b>Bounty de liquidação</b> (pote de ~30): pago quando o mercado fecha, se a evidência empurrou a estimativa <i>para o resultado certo</i>.", "<b>Settlement bounty</b> (~30 pot): paid when the market resolves, if the evidence pushed the estimate <i>toward the actual outcome</i>.")}</li>
      </ul>
      <p class="muted">${t("Pagamentos em USDC.e na carteira Delphi (o endereço do seu perfil), 24 h depois de fixados. Até lá, o bounty aparece como <b>retido</b>; o valor de liquidação (“até X”) é um teto, não um valor garantido.", "Paid in USDC.e to the Delphi wallet (the address on your profile), 24 h after being fixed. Until then the bounty shows as <b>held</b>; the settlement amount (“up to X”) is a ceiling, not an amount owed.")}</p>
    </div>

    <div class="card">
      <h3>${t("3. Ranking e prêmio", "3. Ranking and prizes")}</h3>
      <ul>
        <li>${t("O ranking é o <b>valor total</b> ganho (julgamento + liquidação), não a taxa de acerto.", "The ranking is the <b>total value</b> earned (judgment + settlement), not the hit rate.")}</li>
        <li>${t("Para receber prêmio: <b>≥ 10 submissões julgadas</b> em <b>≥ 3 mercados</b>.", "To receive a prize: <b>≥ 10 judged submissions</b> across <b>≥ 3 markets</b>.")}</li>
        <li>${t("1º US$ 3.000 · 2º US$ 2.000 · 3º US$ 1.000, mais 5 × US$ 250 por feedback útil (bugs, experiência).", "1st US$3,000 · 2nd US$2,000 · 3rd US$1,000, plus 5 × US$250 for useful feedback (bugs, UX).")}</li>
        <li>${t("Empate: vence quem chegou primeiro ao valor.", "Ties: whoever reached the value first wins.")}</li>
      </ul>
    </div>

    <div class="card">
      <h3>${t("4. Limites", "4. Limits")}</h3>
      <ul>
        <li>${t("<b>3 submissões por mercado</b> (1 se a conta virar Restricted).", "<b>3 submissions per market</b> (1 if the account becomes Restricted).")}</li>
        <li>${t("<b>5 por hora</b> e um teto diário de recompensa.", "<b>5 per hour</b> and a daily reward cap.")}</li>
        <li>${t("Cada submissão: no máximo <b>3 itens</b> (nota, cada link, cada arquivo) e nota de até 8.000 caracteres.", "Each submission: at most <b>3 items</b> (note, each link, each file) and a note of up to 8,000 characters.")}</li>
        <li>${t("Cada mercado tem um <b>prazo de evidência</b>, antes do fechamento.", "Each market has an <b>evidence cutoff</b>, before it closes.")}</li>
        <li>${t("Duplicatas devolvem a vaga no mercado e o envio da hora.", "Duplicates refund the market slot and the hourly submit.")}</li>
      </ul>
    </div>

    <div class="card">
      <h3>${t("5. Saúde da conta", "5. Account health")}</h3>
      <ul>
        <li>${t("<b>Standard</b>: limites normais. <b>Restricted</b>: 1 envio por mercado e teto menor.", "<b>Standard</b>: normal limits. <b>Restricted</b>: 1 submission per market and a lower cap.")}</li>
        <li>${t("A Delphi mede o <b>rendimento</b> das últimas 20 submissões julgadas. Muitas sem valor podem levar ao Restricted.", "Delphi tracks the <b>yield</b> of the last 20 judged submissions. Too many worthless ones can lead to Restricted.")}</li>
        <li>${t("Veredito de <b>manipulação</b> ou texto bloqueado conta como advertência. 10 em 24 h bloqueiam a conta.", "A <b>manipulation</b> verdict or blocked text counts as a strike. 10 within 24 h block the account.")}</li>
      </ul>
    </div>

    <div class="card">
      <h3>${t("6. O que paga e o que não paga", "6. What pays and what doesn't")}</h3>
      <p><b>${t("Paga:", "Pays:")}</b> ${t("fatos datados e com fonte que o forecaster ainda não tem, como cálculos sobre dados oficiais, registros primários recentes, fontes em idioma local e conexões entre domínios.", "dated, sourced facts the forecaster doesn't have yet, such as calculations on official data, fresh primary records, local-language sources and cross-domain connections.")}</p>
      <p><b>${t("Não paga:", "Doesn't pay:")}</b> ${t("notícias amplamente divulgadas, documentos fáceis de achar (o forecaster lê sozinho), odds de outros mercados, opinião, “nada mudou”, eventos já agendados e conhecidos.", "widely reported news, easy-to-find documents (the forecaster reads them itself), odds from other markets, opinion, “nothing changed”, known scheduled events.")}</p>
      <p><b>${t("Proibido:", "Forbidden:")}</b> ${t("enviar os dois lados do mesmo mercado (a liquidação se anula), inventar dados, tentar instruir o juiz.", "submitting both sides of a market (settlement cancels out), fabricating data, trying to instruct the judge.")}</p>
    </div>
  </div>

  <h3>${t("Vereditos possíveis", "Possible verdicts")}</h3>
  <div class="table-wrap"><table>
    <thead><tr><th>${t("Veredito", "Verdict")}</th><th>${t("Significado", "Meaning")}</th><th>${t("O que fazer", "What to do")}</th></tr></thead>
    <tbody>
      <tr><td>${badge("accepted")} + bounty</td><td>${t("Fato novo que mexeu na previsão.", "New fact that moved the forecast.")}</td><td>${t("Nada, deu certo.", "Nothing, it worked.")}</td></tr>
      <tr><td>${badge("accepted")} ${t("sem bounty", "no bounty")}</td><td>${t("Válido, mas mexeu pouco (<code>below_minimum</code>).", "Valid, but moved it too little (<code>below_minimum</code>).")}</td><td>${t("Buscar um fato com impacto maior.", "Find a fact with more impact.")}</td></tr>
      <tr><td>${badge("duplicate")}</td><td>${t("O forecaster ou outro participante já tinha a informação.", "The forecaster or another entrant already had it.")}</td><td>${t("Seguir para outro fato ou mercado.", "Move to another fact or market.")}</td></tr>
      <tr><td>${badge("unverifiable")}</td><td>${t("O juiz não conseguiu confirmar pela fonte.", "The judge couldn't confirm it from the source.")}</td><td>${t("Reenviar com o documento anexado.", "Resubmit with the document attached.")}</td></tr>
      <tr><td>${badge("irrelevant")}</td><td>${t("Não afeta o critério de resolução.", "Doesn't bear on the resolution criteria.")}</td><td>${t("Reler o critério.", "Reread the criteria.")}</td></tr>
      <tr><td>${badge("manipulation")}</td><td>${t("Tentou influenciar o juiz ou trouxe dados inventados.", "Tried to steer the judge or included invented data.")}</td><td>${t("Parar e revisar. Conta como advertência.", "Stop and review. It counts as a strike.")}</td></tr>
    </tbody>
  </table></div>

  <h3>${t("Nosso fluxo de trabalho", "Our workflow")}</h3>
  <div class="flow">
    <div><b>${t("Agendar", "Schedule")}</b>${t("Checagens com hora marcada, 2 a 4 h antes de cada prazo. Ao fim de cada uma, a lista de mercados é revista e sempre ficam pelo menos 3 checagens futuras agendadas.", "Timed checks, 2 to 4 h before each cutoff. At the end of each one the market list is reviewed and at least 3 future checks always stay scheduled.")}</div>
    <div><b>${t("Vigiar", "Watch")}</b>${t("Entre as checagens, o vigia de fontes (<code>pnpm cli sources --every 300</code>) confere a cada 5 minutos as fontes primárias dos mercados mais próximos e avisa quando surge uma linha nova. Ele só lê páginas públicas, não usa créditos do Claude e nunca envia nada.", "Between checks, the source watcher (<code>pnpm cli sources --every 300</code>) checks the primary sources of the nearest markets every 5 minutes and flags any new line. It only reads public pages, uses no Claude credits and never submits anything.")}</div>
    <div><b>${t("Pesquisar", "Research")}</b>${t("O Claude lê o critério de resolução e busca um fato novo e datado em fonte primária. Sem fato fresco e decisivo, a recomendação é pular.", "Claude reads the resolution criteria and looks for a new, dated fact in a primary source. With no fresh, decisive fact, the advice is to skip.")}</div>
    <div><b>${t("Verificar", "Gate")}</b>${t("<code>pnpm cli check</code> bloqueia notas sem fato, fonte datada ou critério, e notas com linguagem arriscada.", "<code>pnpm cli check</code> blocks notes missing a fact, dated source or criterion, and notes with risky language.")}</div>
    <div><b>${t("Avisar", "Alert")}</b>${t("Assim que a nota fica pronta, você recebe o e-mail “[Delphi] Aprovar: &lt;pasta&gt;” (nos seus dois endereços) e uma mensagem no app do Claude, com o fato, o lado e o prazo. Cada e-mail lista as próximas checagens.", "As soon as a note is ready, you get the email “[Delphi] Aprovar: &lt;dir&gt;” (at both your addresses) and a message in the Claude app, with the fact, side and cutoff. Every email lists the next checks.")}</div>
    <div><b>${t("Aprovar", "Approve")}</b>${t("Só a sua resposta exata “aprovo &lt;pasta&gt;” libera o envio. Sem resposta, nada é enviado. A ferramenta trava a direção do mercado.", "Only your exact reply “aprovo &lt;dir&gt;” releases the submission. No reply, nothing is sent. The tool locks the market's direction.")}</div>
    <div><b>${t("Enviar e aprender", "Submit and learn")}</b>${t("<code>pnpm cli submit</code> envia, espera o veredito e registra tudo. O resultado chega no e-mail “[Delphi] Resultado” e aparece neste painel.", "<code>pnpm cli submit</code> sends, waits for the verdict and logs everything. The result arrives in a “[Delphi] Resultado” email and shows on this dashboard.")}</div>
  </div>

  <h3>${t("Feedback: relatos para a Delphi", "Feedback: reports to Delphi")}</h3>
  <div class="card">
    <p>${t("Além de minerar evidência, a competição paga <b>5 × US$ 250</b> pelos relatos de feedback mais úteis: problemas que atrapalham qualquer participante, como erros da API, vereditos sem explicação e lacunas na documentação. É um prêmio que não depende de acertar mercado nenhum.", "Besides mining evidence, the competition pays <b>5 × US$250</b> for the most useful feedback reports: problems that get in any entrant's way, such as API errors, unexplained verdicts and documentation gaps. This prize doesn't depend on getting any market right.")}</p>
    <p class="analogy"><span aria-hidden="true">💡</span> ${t("É o cliente oculto de uma loja: usa o serviço de verdade e anota tudo o que emperrou, com detalhes suficientes para a loja corrigir.", "It's a mystery shopper: uses the service for real and writes down everything that got stuck, with enough detail for the shop to fix it.")}</p>
    <ol>
      <li>${t("<b>Anotar:</b> durante as checagens e envios, cada problema da plataforma vira um rascunho em <code>data/feedback/</code>, em inglês e sem revelar a estratégia.", "<b>Note:</b> during checks and submissions, each platform problem becomes a draft in <code>data/feedback/</code>, in English and without revealing strategy.")}</li>
      <li>${t("<b>Escrever para reproduzir:</b> o que aconteceu (com dados), como repetir, o que se esperava e por que importa. Relato que a equipe consegue repetir é relato que ela corrige.", "<b>Write it to be reproducible:</b> what happened (with data), how to repeat it, what was expected and why it matters. A report the team can reproduce is a report it fixes.")}</li>
      <li>${t("<b>Aprovar:</b> você recebe o e-mail “[Delphi] Aprovar feedback” e responde “aprovo feedback &lt;NN&gt;”. Nada sai sem isso.", "<b>Approve:</b> you get the “[Delphi] Aprovar feedback” email and reply “aprovo feedback &lt;NN&gt;”. Nothing goes out without it.")}</li>
      <li>${t("<b>Enviar e registrar:</b> <code>pnpm cli feedback</code> envia e grava o recibo. A aba Feedback mostra o que foi enviado e o que ainda é rascunho, com uma explicação simples de cada um.", "<b>Send and log:</b> <code>pnpm cli feedback</code> sends and stores the receipt. The Feedback tab shows what was sent and what is still a draft, with a plain explanation of each.")}</li>
      <li>${t("<b>Relatório final:</b> no último dia, antes do encerramento, um relato geral resume a experiência e a mudança que mais ajudaria os participantes.", "<b>Final report:</b> on the last day, before the close, an overall report sums up the experience and the one change that would help entrants most.")}</li>
    </ol>
    <p class="muted">${t("Feedback não é recurso de veredito: discordar com fatos é útil; pressionar por pagamento não é.", "Feedback is not a verdict appeal: disagreeing with facts is useful; pushing for payment is not.")}</p>
  </div>

  <h3>${t("Glossário rápido", "Quick glossary")}</h3>
  <div class="card"><dl>
    <dt>${t("Prazo de evidência", "Evidence cutoff")}</dt><dd>${t("Último momento para enviar evidência a um mercado.", "Last moment to send evidence to a market.")}</dd>
    <dt>${t("Pote restante", "Pot left")}</dt><dd>${t("Quanto do bounty de julgamento ainda não foi pago. Cai a cada evidência premiada.", "How much of the judgment bounty is still unpaid. Drops with every rewarded piece of evidence.")}</dd>
    <dt>${t("Liquidação até", "Settlement up to")}</dt><dd>${t("O máximo que uma submissão ainda pode render quando o mercado fechar. É um teto, não um valor garantido.", "The most a submission can still earn when the market resolves. A ceiling, not an amount owed.")}</dd>
    <dt>${t("Trava de direção", "Direction lock")}</dt><dd>${t("Depois do primeiro envio num mercado, a ferramenta só aceita evidências para o mesmo lado.", "After the first submission on a market, the tool only accepts evidence for the same side.")}</dd>
    <dt>Mainnet</dt><dd>${t("A rede real da Delphi. Não existe ambiente de teste, e cada envio é real.", "Delphi's real network. There is no test environment; every submission is real.")}</dd>
  </dl></div>
</section>`;
