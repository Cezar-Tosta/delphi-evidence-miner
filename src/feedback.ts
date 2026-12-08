/**
 * Feedback entries for Delphi (bug reports, UX notes, verdict disputes).
 *
 * POST https://feedback.delphi.fyi/v1/feedback with the Mainnet API key in
 * `x-api-key`. The five most useful entries of the competition win a bounty.
 */

export const FEEDBACK_URL = "https://feedback.delphi.fyi/v1/feedback";

export const AREAS = [
  "api",
  "keys",
  "markets",
  "judging",
  "rewards",
  "docs",
  "site",
  "other",
] as const;
export type FeedbackArea = (typeof AREAS)[number];

export interface FeedbackEntry {
  area: FeedbackArea;
  text: string;
  title?: string;
  marketId?: string;
  submissionId?: string;
}

export function validateFeedback(entry: FeedbackEntry): string[] {
  const problems: string[] = [];
  if (!AREAS.includes(entry.area)) problems.push(`area must be one of ${AREAS.join(", ")}`);
  if (entry.text.length < 1 || entry.text.length > 4000)
    problems.push("text must be 1 to 4000 characters");
  if (entry.title !== undefined && (entry.title.length > 120 || /[\r\n]/.test(entry.title))) {
    problems.push("title must be one line of at most 120 characters");
  }
  if (entry.submissionId !== undefined && !/^[\x21-\x7e]{1,64}$/.test(entry.submissionId)) {
    problems.push("submissionId must be 1 to 64 printable ASCII characters without spaces");
  }
  return problems;
}

export async function sendFeedback(
  entry: FeedbackEntry,
  apiKey: string,
  wallet: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string; createdAt: string }> {
  const res = await fetchFn(FEEDBACK_URL, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "content-type": "application/json",
      "x-agent-id": "delphi-evidence-miner",
      "x-agent-harness": "claude-code",
    },
    body: JSON.stringify({ wallet, ...entry }),
  });
  const body = await res.text();
  if (res.status !== 201) throw new Error(`feedback: HTTP ${res.status} ${body.slice(0, 300)}`);
  return JSON.parse(body) as { id: string; createdAt: string };
}

export interface SentFeedback {
  id: string;
  createdAt: string;
  title?: string;
}

/** The account's own entries, newest first. */
export async function listMyFeedback(
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<SentFeedback[]> {
  const res = await fetchFn(`${FEEDBACK_URL}?mine=1`, { headers: { "x-api-key": apiKey } });
  if (!res.ok) throw new Error(`feedback list: HTTP ${res.status}`);
  const body = (await res.json()) as SentFeedback[] | { items?: SentFeedback[] };
  return Array.isArray(body) ? body : (body.items ?? []);
}
