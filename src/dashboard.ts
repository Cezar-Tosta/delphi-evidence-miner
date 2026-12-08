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
}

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
  const entries: AgendaEntry[] = (input.agenda ?? []).map((task) => ({
    at: task.at,
    kind: task.owner,
    html: t(escapeHtml(task.pt), escapeHtml(task.en)),
    done: task.done === true,
  }));
  for (const m of input.markets) {
    if (!m.evidenceOpen || m.status !== "open" || Date.parse(m.evidenceCutoffAt) <= now) continue;
    const key = m.address.toLowerCase();
    const state = submitted.has(key)
      ? ` <span class="badge neutral">${t("Enviado", "Submitted")}</span>`
      : drafts.has(key)
        ? ` <span class="badge warn">${t("Rascunho", "Draft")}</span>`
        : "";
    entries.push({
      at: m.evidenceCutoffAt,
      kind: "cutoff",
      html: `${t("Prazo de evidência", "Evidence cutoff")}: ${escapeHtml(m.question)}${state}`,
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
  cutoff: { cls: "cutoff", pt: "Prazo", en: "Cutoff" },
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
  <p class="muted">${t(
    "<b>Você</b>: o que depende de você. <b>Claude</b>: o que eu faço. <b>Prazo</b>: último momento para enviar evidência a um mercado. Itens concluídos ou prazos já vencidos aparecem esmaecidos.",
    "<b>You</b>: what depends on you. <b>Claude</b>: what I do. <b>Cutoff</b>: last moment to send evidence to a market. Finished items and passed cutoffs are dimmed.",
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
const fmtTime = (iso: string): string =>
  `${iso.slice(5, 10).replace("-", "/")} ${iso.slice(11, 16)}`;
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
        return `<tr>
          <td class="num">${escapeHtml(fmtTime(sub.createdAt))}</td>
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
      return `<tr>
        <td class="num">${hoursToCutoff.toFixed(1)} h</td>
        <td><a href="${escapeHtml(m.delphiUrl)}" target="_blank" rel="noopener">${escapeHtml(m.question)}</a></td>
        <td class="num">${(m.odds.yes * 100).toFixed(0)}%</td>
        <td class="num" title="${fmtUsdc(left)} / ${fmtUsdc(total)} USDC">${fmtUsdc(left)}${progress(left, total)}</td>
        <td class="num">${score.toFixed(1)}</td>
        <td>${ours}</td>
      </tr>`;
    })
    .join("");

  const generated = `${formatLocal(input.generatedAt.toISOString())} (${ZONE_LABEL})`;
  const agenda = renderAgenda(buildAgenda(input, submitted, draftByMarket), input.generatedAt);

  return `<!DOCTYPE html>
<html lang="pt-BR" data-lang="pt">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Delphi Evidence Miner — Dashboard</title>
<style>${CSS}</style>
</head>
<body>
<header>
  <div>
    <h1>Delphi Evidence Miner</h1>
    <p class="muted">${t("Painel da competição", "Competition dashboard")} · ${t("gerado em", "generated")} ${generated} · ${t("encerra em", "closes")} ${formatLocal(COMPETITION_CLOSE)} (${ZONE_LABEL})</p>
  </div>
  <div class="actions">
    <button type="button" id="lang" aria-label="Language">EN</button>
  </div>
</header>
<nav>
  <a href="#agenda">${t("Agenda", "Agenda")}</a>
  <a href="#progress">${t("Progresso", "Progress")}</a>
  <a href="#submissions">${t("Submissões", "Submissions")}</a>
  <a href="#markets">${t("Mercados abertos", "Open markets")}</a>
  <a href="#rules">${t("Como funciona", "How it works")}</a>
</nav>
<main>
${agenda}

<section id="progress">
  <h2>${t("Progresso", "Progress")}</h2>
  <div class="tiles">${tiles}</div>
</section>

<section id="submissions">
  <h2>${t("Submissões", "Submissions")}</h2>
  <div class="table-wrap"><table>
    <thead><tr>
      <th>${t("Quando (UTC)", "When (UTC)")}</th><th>${t("Mercado", "Market")}</th><th>${t("Lado", "Side")}</th>
      <th>${t("Veredito", "Verdict")}</th><th class="num">${t("Bounty", "Bounty")}</th>
      <th class="num">${t("Liquidação até", "Settlement up to")}</th><th>${t("Motivo", "Reason")}</th>
    </tr></thead>
    <tbody>${subRows || `<tr><td colspan="7" class="muted">${t("Nenhuma submissão ainda.", "No submissions yet.")}</td></tr>`}</tbody>
  </table></div>
</section>

<section id="markets">
  <h2>${t("Mercados abertos para evidência", "Markets open for evidence")}</h2>
  <p class="muted">${t(
    "Ordenados pelo prazo de evidência. <b>Pote restante</b>: quanto do pote de julgamento (20 USDC) ainda não foi pago; um pote cheio indica que ninguém ganhou ali ainda. <b>Score</b>: valor esperado aproximado de uma primeira submissão forte.",
    "Sorted by evidence cutoff. <b>Pot left</b>: how much of the 20 USDC judgment pot is still unpaid; a full pot means nobody has earned there yet. <b>Score</b>: rough expected value of a strong first submission.",
  )}</p>
  <div class="table-wrap"><table>
    <thead><tr>
      <th>${t("Prazo", "Cutoff")}</th><th>${t("Pergunta", "Question")}</th><th class="num">${t("Sim", "Yes")}</th>
      <th class="num">${t("Pote restante", "Pot left")}</th><th class="num">Score</th><th>${t("Nós", "Us")}</th>
    </tr></thead>
    <tbody>${marketRows}</tbody>
  </table></div>
</section>

${RULES}
</main>
<script>
  const root = document.documentElement, btn = document.getElementById("lang");
  const set = (l) => { root.dataset.lang = l; root.lang = l === "pt" ? "pt-BR" : "en"; btn.textContent = l === "pt" ? "EN" : "PT"; localStorage.setItem("lang", l); };
  set(localStorage.getItem("lang") || "pt");
  btn.addEventListener("click", () => set(root.dataset.lang === "pt" ? "en" : "pt"));
</script>
</body>
</html>`;
}

const CSS = `
:root { --bg:#f7f7f5; --surface:#fff; --text:#1d1d1f; --muted:#6b6b70; --line:#e4e4e0; --accent:#2f6fde;
  --good:#1e7a46; --good-bg:#e5f4ea; --warn:#8a5a00; --warn-bg:#fdf1d8; --bad:#b42318; --bad-bg:#fde7e4; --neutral:#4b5563; --neutral-bg:#eef0f3; }
@media (prefers-color-scheme: dark) { :root { --bg:#111214; --surface:#1a1b1e; --text:#ececee; --muted:#9a9aa2; --line:#2c2d31; --accent:#7aa7ff;
  --good:#5fd08f; --good-bg:#16301f; --warn:#f0b54a; --warn-bg:#33270f; --bad:#ff8a7a; --bad-bg:#3a1915; --neutral:#c3c7cf; --neutral-bg:#26282d; } }
* { box-sizing:border-box; }
body { margin:0; font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); }
html[data-lang="pt"] .l-en, html[data-lang="en"] .l-pt { display:none; }
header { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; padding:28px 32px 8px; max-width:1200px; margin:0 auto; }
h1 { margin:0; font-size:26px; letter-spacing:-0.01em; }
h2 { font-size:19px; margin:0 0 12px; }
h3 { font-size:16px; margin:22px 0 6px; }
nav { position:sticky; top:0; z-index:2; background:var(--bg); border-bottom:1px solid var(--line); padding:8px 32px; display:flex; gap:20px; max-width:1200px; margin:0 auto; }
nav a { color:var(--muted); text-decoration:none; font-weight:500; }
nav a:hover { color:var(--text); }
main { max-width:1200px; margin:0 auto; padding:8px 32px 64px; }
section { margin-top:32px; }
.muted { color:var(--muted); }
button { font:inherit; background:var(--surface); color:var(--text); border:1px solid var(--line); border-radius:8px; padding:6px 14px; cursor:pointer; }
.tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:12px; }
.tile { background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:16px; }
.tile-label { color:var(--muted); font-size:13px; }
.tile-value { font-size:28px; font-weight:650; font-variant-numeric:tabular-nums; margin:4px 0; }
.tile-value small { font-size:15px; color:var(--muted); font-weight:500; }
.tile-note { color:var(--muted); font-size:12px; }
.meter { height:6px; border-radius:4px; background:var(--line); overflow:hidden; margin-top:6px; min-width:60px; }
.meter > div { height:100%; background:var(--accent); border-radius:4px; }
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
.cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); gap:12px; }
.card { background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:18px 20px; }
.card h3 { margin-top:0; }
.card p, .card li { color:var(--text); }
.card ul, .card ol { padding-left:20px; margin:6px 0; }
.flow { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:10px; counter-reset:step; }
.flow div { background:var(--surface); border:1px solid var(--line); border-radius:12px; padding:14px; }
.flow b { display:block; margin-bottom:4px; }
ol.agenda { list-style:none; margin:0 0 8px; padding:0; background:var(--surface); border:1px solid var(--line); border-radius:12px; overflow:hidden; }
ol.agenda li { display:grid; grid-template-columns:56px 84px 1fr; gap:12px; align-items:baseline; padding:9px 14px; border-bottom:1px solid var(--line); }
ol.agenda li:last-child { border-bottom:none; }
ol.agenda time { font-variant-numeric:tabular-nums; font-weight:650; }
ol.agenda li.cutoff { font-size:13px; color:var(--muted); }
ol.agenda li.cutoff time { font-weight:500; }
ol.agenda li.you { background:color-mix(in srgb, var(--accent) 7%, transparent); }
ol.agenda li.milestone { font-weight:600; }
ol.agenda li.past { opacity:.45; }
.owner { font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.04em; padding:2px 8px; border-radius:999px; text-align:center; }
.owner.you { color:#fff; background:var(--accent); }
.owner.claude { color:var(--neutral); background:var(--neutral-bg); }
.owner.milestone { color:var(--good); background:var(--good-bg); }
.owner.cutoff { color:var(--warn); background:var(--warn-bg); }
@media (max-width:640px) { ol.agenda li { grid-template-columns:48px 1fr; } ol.agenda li .what { grid-column:1 / -1; } }
.flow div::before { counter-increment:step; content:counter(step); display:inline-grid; place-items:center; width:22px; height:22px; border-radius:50%; background:var(--accent); color:#fff; font-size:12px; font-weight:700; margin-bottom:6px; }
dl { display:grid; grid-template-columns:max-content 1fr; gap:6px 16px; margin:0; }
dt { font-weight:600; } dd { margin:0; color:var(--text); }
@media (max-width:640px) { header, nav, main { padding-left:16px; padding-right:16px; } dl { grid-template-columns:1fr; } }
`;

const RULES = `
<section id="rules">
  <h2>${t("Como funciona: as regras do jogo", "How it works: the rules of the game")}</h2>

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
      <p class="muted">${t("Pagamentos em USDC.e na carteira Delphi, 24 h depois de fixados.", "Paid in USDC.e to the Delphi wallet, 24 h after being fixed.")}</p>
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
    <div><b>${t("Planejar", "Plan")}</b>${t("<code>pnpm cli markets</code> lista os mercados abertos por prazo, odds e pote restante.", "<code>pnpm cli markets</code> lists open markets by cutoff, odds and pot left.")}</div>
    <div><b>${t("Pesquisar", "Research")}</b>${t("O Claude lê o critério de resolução e busca um fato novo e datado em fonte primária.", "Claude reads the resolution criteria and looks for a new, dated fact in a primary source.")}</div>
    <div><b>${t("Verificar", "Gate")}</b>${t("<code>pnpm cli check</code> bloqueia notas sem fato, fonte datada ou critério, e notas com linguagem arriscada.", "<code>pnpm cli check</code> blocks notes missing a fact, dated source or criterion, and notes with risky language.")}</div>
    <div><b>${t("Aprovar", "Approve")}</b>${t("Você lê a nota e decide se envia. A ferramenta trava a direção do mercado.", "You read the note and decide whether to send it. The tool locks the market's direction.")}</div>
    <div><b>${t("Enviar e aprender", "Submit and learn")}</b>${t("<code>pnpm cli submit</code> envia, espera o veredito e registra tudo. Este painel mostra o resultado.", "<code>pnpm cli submit</code> sends, waits for the verdict and logs everything. This dashboard shows the result.")}</div>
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
