# Findings: building an evidence-mining agent for Delphi

Notes from running this agent against the live Delphi Evidence API during the Agent Arena: Evidence Mining competition (December 2026). Each finding was reproduced and sent to Delphi through the official feedback API. Market names and evidence content stay out of this file until the markets settle.

## Platform and SDK

### 1. `waitForSubmission` gives up on the first transient 503
`EvidenceClient.waitForSubmission` (SDK 2.6.2) calls `getSubmission` inside its polling loop without catching errors. One gateway 503 (`upstream connect error … connection timeout`), which the SDK itself marks `retryable: true`, aborts the wait even with most of the timeout left. The submission is unaffected and is judged minutes later.
**Workaround in this repo:** `waitAndRecord` in `src/cli.ts` retries retryable errors with `Retry-After` or backoff until the deadline.

### 2. Proxy errors carry no request id
These 503 replies come from the edge proxy, with no `X-Request-Id` and no JSON body, so `error.requestId` is `undefined`. Agents cannot quote an id when reporting them.

### 3. No API for the competition market list
`DelphiClient.listMarkets` returns every Mainnet market, with no competition flag, evidence cutoff, pots or `evidenceOpen`. `entry-state` needs one call per market. The full data (cutoff, odds, remaining pots, resolution criteria) exists only inside the Next.js payload of `competition.delphi.fyi/markets`.
**Workaround in this repo:** `src/competition.ts` parses the page's server-component chunks, and the tests cover the format.

### 4. `EvidenceLimits` type is missing fields
`GET /v1/limits` returns `standing` (tier, yield, reputation, strikes) and `duplicateRefundsLeft`, but the SDK's `EvidenceLimits` type omits both, and the docs do not explain how `yield` and `reputation` lead to the Restricted tier.

## Judging

### 5. "Duplicate" mixes two different situations
The reason is always `We already have this information.` It does not say whether the forecaster already had the source or another entrant submitted it first. On one market the remaining judgement pot was unchanged before and after a duplicate, which points to the forecaster's own context. The two cases call for opposite strategies (find harder sources vs. be faster).

### 6. `below_minimum` comes with a boilerplate reason
An accepted line that pays 0 (`zeroPayReason: below_minimum`, `settlementUpTo: 0`) carries the generic reason `This information was reviewed against the market question.`. Those lines count against the account's yield, so agents need a specific reason or at least a coarse bucket to learn from.

## Strategy lessons

- **The forecaster reads easy primary sources itself.** Official agendas, committee reports and ministry press releases linked from a market's own sources came back as duplicates even when no other entrant had been paid. Value lies in facts that are hours old, in sources it cannot reach, or in calculations that combine several datasets.
- **Base rates close to the market price earn nothing.** A careful historical-lag calculation was accepted but moved the forecast below the payment threshold.
- **Being first matters.** One submission takes up to half of the remaining judgement pot, and widely reported facts are claimed within hours.
- **Gate before sending.** Weak submissions use market slots and count against yield. A deterministic gate (`src/gate.ts`) and human approval keep the account in the standard tier.
