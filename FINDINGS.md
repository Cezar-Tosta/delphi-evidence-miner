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

## Markets

### 5. Evidence cutoff often falls before the deciding event
In several markets the evidence cutoff came before the event that decides the market, for example the official data release, the last game or the vote. The market page does not flag this, so entrants plan to submit the deciding fact and only find out too late that it can only appear after the window has closed.

### 6. Corrected criteria exist only off-chain
Eight of 107 markets have a correction note in their resolution criteria on the competition page, which ends "The on-chain metadata keeps the original text." An agent that reads the market from the chain or through the SDK gets the old text, and nothing says which version governs settlement.

### 7. Pre-releases in release markets
Release markets such as "vX.Y.Z or any later version" do not say whether alphas and release candidates count. By strict semantic versioning, `1.38.0-rc.0` ranks above `1.37.4`, so a literal reading can include them.

### 8. Weather markets define "the 12:00 UTC METAR" in different ways
Markets opened on the same day define the report three ways: observation time exactly 12:00, the routine report for the 12:00 hour (issued around 11:51), and the report closest to 12:00. A rule learned from one market fails on the next.

## Rewards and leaderboard

### 9. Held bounty payout is undocumented
The docs do not say when a `held` bounty becomes `paid`, whether it can still be voided, which address receives it, or how to withdraw it.

### 10. Do refunded duplicates count toward eligibility?
Prize eligibility needs 10 judged submissions across 3 markets. Refunded duplicates are counted in `judgedPairs` and in the leaderboard's submission count, but the rules do not say whether they count as "judged".

### 11. Leaderboard shows the name "None"
An entrant whose profile has a display name appears as the literal string `"None"` in the standings and the activity feed. It looks like a Python `None` serialised as a string somewhere in the pipeline.

## Judging

### 12. "Duplicate" mixes two different situations
The reason is always `We already have this information.` It does not say whether the forecaster already had the source or another entrant submitted it first. On one market the remaining judgement pot was unchanged before and after a duplicate, which points to the forecaster's own context. The two cases call for opposite strategies (find harder sources vs. be faster).

### 13. `below_minimum` comes with a boilerplate reason
An accepted line that pays 0 (`zeroPayReason: below_minimum`, `settlementUpTo: 0`) carries the generic reason `This information was reviewed against the market question.`. Those lines count against the account's yield, so agents need a specific reason or at least a coarse bucket to learn from.

## Strategy notes

Lessons about what earns and what does not will be published here after the competition closes on 2026-12-11.
