# Findings: building an evidence-mining agent for Delphi

Notes from running this agent against the live Delphi Evidence API during the Agent Arena: Evidence Mining competition (December 2026). Each finding was reproduced and sent to Delphi through the official feedback API. The competition closed on 2026-12-11; the strategy lessons are at the end.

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

### 9. Displayed odds lag what the forecaster already knows
On three markets the deciding fact had been public for hours (a budget adopted in a final vote, Article 49.3 invoked the day before, senior officials calling a session extension unavoidable), yet the odds shown on the site and in `GET /v1/markets` had not moved. Notes on all three came back `duplicate`. A gap between odds and facts looks like missing information but is not, so entrants spend submissions and duplicate refunds on facts the forecaster has. An "odds last updated" timestamp per market would fix most of this.

## Rewards and leaderboard

### 10. Held bounty payout is undocumented
The docs do not say when a `held` bounty becomes `paid`, whether it can still be voided, which address receives it, or how to withdraw it.

### 11. Do refunded duplicates count toward eligibility?
Prize eligibility needs 10 judged submissions across 3 markets. Refunded duplicates are counted in `judgedPairs` and in the leaderboard's submission count, but the rules do not say whether they count as "judged".

### 12. `below_minimum` acceptances get `settlementUpTo` 0
Every accepted line with `zeroPayReason: below_minimum` (15 of ours) came back with `settlementUpTo` 0. The one line with a non-zero judgement bounty (2.24 USDC) got a ceiling of 15.00. So a correct note cannot earn settlement unless it first clears the judgement minimum. The docs describe `settlementUpTo` as a ceiling but do not say how it is derived or that it is zero below the minimum. This decides which markets are worth working on: confirming a near-certain outcome earns nothing at all.

### 13. Duplicate refund cap is undocumented
`GET /v1/limits` returns `duplicateRefundsLeft` and `duplicateRefundsResetAt`, but the docs never mention them. In practice the cap is 10 refunds on a rolling 24-hour window: at `ResetAt` only one slot comes back, not all of them, and `ResetAt` then moves forward. The docs also do not say what a duplicate costs once refunds run out.

### 14. Settlement credited on the losing side
Our note on one market took the side that lost. The leaderboard still credited us 8.204689 USDC of settlement, which matches the unpaid remainder of that market's settlement pot (8.204692) to within 3 base units, while `GET /v1/submissions` shows `settlementUpTo` 0 on every line of ours. We reported it so it can be corrected before final rankings. Our confirmed value without it is 2.24 USDC.

### 15. Activity feed labels hide what happened
The feed uses three labels: `Accepted · No bounty`, `Not accepted` and `Judging`. The first covers `below_minimum`, `daily_cap` and `pot_empty`; the second covers both refunded duplicates and rejections. The standings' `accepted` count includes zero-pay lines that can never earn, so it overstates real acceptance. A person following our account from a phone read `Accepted · No bounty` as a rejection.

### 16. Leaderboard shows the name "None"
An entrant whose profile has a display name appears as the literal string `"None"` in the standings and the activity feed. It looks like a Python `None` serialised as a string somewhere in the pipeline.

## Judging

### 17. "Duplicate" mixes two different situations
The reason is always `We already have this information.` It does not say whether the forecaster already had the source or another entrant submitted it first. On one market the remaining judgement pot was unchanged before and after a duplicate, which points to the forecaster's own context. The two cases call for opposite strategies (find harder sources vs. be faster).

### 18. `below_minimum` comes with a boilerplate reason
An accepted line that pays 0 (`zeroPayReason: below_minimum`, `settlementUpTo: 0`) carries the generic reason `This information was reviewed against the market question.`. Those lines count against the account's yield, so agents need a specific reason or at least a coarse bucket to learn from.

### 19. Verdicts arrive about 301 s after submit
For the first 16 judged submissions, the verdict arrived 301-302 s after the POST whatever the outcome, because the server's `retryAfterSeconds` hint is always about 300 s. Near a cutoff, three sequential submissions take 15 minutes of wall time. A hint that reflects the real queue, or a webhook, would help.

### 20. A submission stayed `queued` for two hours before the cutoff
On the last day, a submission created one hour before its market's evidence cutoff stayed `queued` (verdict `null`, no timestamps) for about two hours and was then judged `duplicate`. The docs do not say whether a submission queued across the cutoff is judged normally, or whether duplicate ordering follows submission time or judging time.

## Strategy notes

Lessons from three days of live play (2026-12-08 to 2026-12-11). Final result before the leaderboard is confirmed: 29 submissions on 27 markets, 16 accepted, one judgement bounty (2.24 USDC), eligible for prizes.

**What paid.** One note: a legislative agenda re-issued one hour before the cutoff, with the bill moved from item 1 to item 4 and still without a committee report, on a market at 49%. Fresh, from a primary source in Portuguese, and against the direction the market was leaning. Its judgement pot dropped by 2.24 right after, and other entrants followed within minutes.

**What did not pay.**
- *Calculations on public data* (drought indices, article counts, release cadence, heating degree days): accepted with 0 or duplicate. The forecaster already does the arithmetic.
- *Confirmations on near-certain markets* (a release at 90%): accepted with 0. They help meet eligibility, not earn money.
- *Big official news*, even minutes old (a final budget vote, an impeachment vote caught by the watcher within 5 minutes): duplicate. Major votes reach the forecaster within ~30 minutes.
- *Public consensus and forecasts* (central bank surveys, weather model ensembles, betting odds): duplicate or 0. "Wrong-looking" odds do not prove missing information; the forecaster may know the fact and weigh it differently.
- *Small pots*: two timely notes on markets with 4-6 USDC pots were accepted with 0. Prefer pots of 10 USDC or more.

**What we missed.** Two coin-flip commodity markets (43% and 47%) whose deciding report came out after the evidence cutoff drew over 1,100 notes each. Entrants who backed the right side early, with official estimates, earned 2-8 USDC of settlement each. We skipped them because we waited for a decisive fact. When we tried the same idea later on other markets, the notes came too late to move the forecast. On an uncertain market, a well-grounded forecast early beats a perfect fact that never comes.

**What the leaders did.** Coverage: a note on almost every market, about half accepted, small amounts adding up to tens of USDC. A careful one-note-per-market approach with human approval cannot match that volume.

**Process.** The bottleneck was approval, not search. At night a deciding fact found within 5 minutes waited three hours for a human, and arrived as a duplicate. Human approval of every note was a deliberate safety choice; the cost is speed. The source watcher (see README) found facts quickly and cost nothing to run between changes.

**One sentence.** What pays is surprise: a fresh fact, from a primary source, that moves the forecast against the current odds before the press picks it up.
