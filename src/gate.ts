/**
 * Quality gate run before every submission.
 *
 * Weak or steering submissions cost more than they earn: they use one of the
 * 3 per-market slots, can move the account to the Restricted tier, and
 * "manipulation" verdicts are strikes. Errors block the submission; warnings
 * are shown for the human reviewer to decide.
 */

import type { Direction } from "./competition.ts";

export const MAX_NOTE_CHARS = 8000;
export const MAX_ITEMS = 3;

export interface GateInput {
  note: string;
  links: string[];
  fileCount: number;
  direction: Direction;
  lockedDirection: Direction | null;
  market: { evidenceOpen: boolean; evidenceCutoffAt: string };
  now?: Date;
}

export interface Finding {
  code: string;
  message: string;
}

export interface GateResult {
  ok: boolean;
  errors: Finding[];
  warnings: Finding[];
}

const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/;

/** Phrases that address the judge or try to steer it. These risk a manipulation verdict. */
const STEERING = [
  /\b(the )?(judge|forecaster|model|grader)\s+(should|must|needs to|ought to)\b/i,
  /\b(you|please)\s+(should|must)\s+(conclude|resolve|rate|accept|update)\b/i,
  /\bconclude that\b/i,
  /\bignore (all |any )?(previous|prior|above) (instructions|text)\b/i,
  /\b(system prompt|as an ai)\b/i,
];

/** Other prediction markets' or bookmakers' odds earn nothing. */
const MARKET_ODDS =
  /\b(polymarket|kalshi|manifold|metaculus|predictit|betfair|bookmaker|betting odds)\b/i;

const OPINION =
  /\b(i think|i believe|in my (view|opinion)|probably|most likely|it seems|we expect|my guess)\b/i;

export function checkSubmission(input: GateInput): GateResult {
  const errors: Finding[] = [];
  const warnings: Finding[] = [];
  const note = input.note.trim();
  const now = input.now ?? new Date();

  if (!input.market.evidenceOpen)
    errors.push({ code: "market_closed", message: "market is not open for evidence" });
  if (Date.parse(input.market.evidenceCutoffAt) <= now.getTime()) {
    errors.push({
      code: "cutoff_passed",
      message: `evidence cutoff ${input.market.evidenceCutoffAt} has passed`,
    });
  }

  const items = (note ? 1 : 0) + input.links.length + input.fileCount;
  if (items === 0) errors.push({ code: "empty", message: "give a note, a link or a file" });
  if (items > MAX_ITEMS)
    errors.push({ code: "too_many_items", message: `${items} items; the limit is ${MAX_ITEMS}` });
  if (note.length > MAX_NOTE_CHARS) {
    errors.push({
      code: "note_too_long",
      message: `${note.length} characters; the limit is ${MAX_NOTE_CHARS}`,
    });
  }

  for (const link of input.links) {
    if (!/^https:\/\/\S+$/.test(link))
      errors.push({ code: "bad_link", message: `not an https URL: ${link}` });
  }

  if (!/^FACT:/m.test(note))
    errors.push({ code: "missing_fact", message: "the note needs a FACT: line" });
  const source = /^SOURCE:(.*)$/m.exec(note)?.[1];
  if (source === undefined)
    errors.push({ code: "missing_source", message: "the note needs a SOURCE: line" });
  else if (!ISO_DATE.test(source)) {
    errors.push({
      code: "undated_source",
      message: "SOURCE: needs a publication or access date (YYYY-MM-DD)",
    });
  }
  if (!/^RESOLUTION CRITERION:/m.test(note)) {
    errors.push({
      code: "missing_criterion",
      message: "the note needs a RESOLUTION CRITERION: line",
    });
  }
  if (!/https:\/\/\S+/.test(note) && input.links.length === 0) {
    warnings.push({ code: "no_link", message: "no link to the original record" });
  }

  if (STEERING.some((re) => re.test(note))) {
    errors.push({
      code: "steering",
      message: "the note addresses or instructs the judge (manipulation risk)",
    });
  }
  if (MARKET_ODDS.test(note)) {
    errors.push({
      code: "market_odds",
      message: "odds from other markets or bookmakers earn nothing",
    });
  }
  if (OPINION.test(note))
    warnings.push({ code: "opinion", message: "opinion or hedging words; state facts only" });

  if (input.lockedDirection !== null && input.lockedDirection !== input.direction) {
    errors.push({
      code: "direction_conflict",
      message: `this market is locked to "${input.lockedDirection}"; settlement nets both sides`,
    });
  }

  return { ok: errors.length === 0, errors, warnings };
}
