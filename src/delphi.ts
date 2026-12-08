import { EvidenceApiError, EvidenceClient } from "@gensyn-ai/gensyn-delphi-sdk";

export const EVIDENCE_BASE_URL = "https://delphi.fyi/v1";

export function evidenceClient(): EvidenceClient {
  const apiKey = process.env["DELPHI_API_ACCESS_KEY"];
  if (!apiKey) throw new Error("DELPHI_API_ACCESS_KEY is not set (put it in .env)");
  return new EvidenceClient({
    baseUrl: EVIDENCE_BASE_URL,
    apiKey,
    agentId: process.env["AGENT_ID"] ?? "delphi-evidence-miner",
    agentHarness: "claude-code",
    agentModel: process.env["AGENT_MODEL"] ?? "claude-opus-5-5",
  });
}

/** One-line description of an API error, with the request id to quote in feedback reports. */
export function describeError(error: unknown): string {
  if (error instanceof EvidenceApiError) {
    const retry = error.retryAfterSeconds === null ? "" : ` (retry in ${error.retryAfterSeconds}s)`;
    const field = error.field === null ? "" : ` [field: ${error.field}]`;
    return `${error.status} ${error.code}: ${error.message}${field}${retry} requestId=${error.requestId ?? "?"}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export const formatUsdc = (baseUnits: string | null | undefined): string =>
  baseUnits === null || baseUnits === undefined ? "-" : (Number(baseUnits) / 1e6).toFixed(2);
