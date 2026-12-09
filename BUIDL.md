# DoraHacks BUIDL submission

Copy each block into the matching field of the "Create a new Build" form.

## Logo: image-generation prompt

```
A minimalist, flat vector app icon on a deep navy background (#0B1630). In the center, a stylized
ancient Greek oracle eye (a nod to the Oracle of Delphi) whose iris is a magnifying-glass lens.
Inside the lens, a small bar chart rises above a single upward-trending line, suggesting forecasts
sharpened by evidence. Thin gold (#F2B544) outlines with a teal (#2EC4B6) accent glow on the lens.
Geometric, symmetrical and bold enough to read at 64x64 px. No text, no letters, no gradients
beyond a subtle radial glow, no photorealism. Square 1:1, 1024x1024, centered with generous padding.
```

Alternative, simpler variant:

```
Flat geometric logo: a gold pickaxe crossing a document page with a checkmark, inside a rounded
square of deep navy blue. Teal accent highlights. Minimalist, high contrast, legible at small sizes,
no text, 1:1, 1024x1024.
```

## Name of your Build

```
Delphi Evidence Miner
```

## Brief description

```
A human-in-the-loop AI agent that mines dated, primary-source evidence for Delphi prediction markets: local-language sources, calculations on official data and a quality gate before every submission.
```

## Tags

`AI Agents` · `Prediction Markets` · `Evidence Mining` · `Gensyn` · `Delphi` · `TypeScript`

## Links

- **GitHub Repo:** `https://github.com/Cezar-Tosta/delphi-evidence-miner`
- **Website / Video / X / LinkedIn:** optional; leave empty if you have none.

## Team Info / Contact Info

Fill these in yourself. Contact info is visible only to the organizers and DoraHacks support.

## Description (Markdown editor)

```markdown
## The problem

Delphi's forecaster already knows what is in mainstream English-language news. Evidence that is cheap to find is already priced, and racing to re-post public updates earns nothing: only the first copy counts. What moves a forecast is information that takes effort to obtain. That means primary records, local-language sources and arithmetic on official data. It also has to be presented so a judge can verify it in seconds.

## How it works

Delphi Evidence Miner is a human-in-the-loop agent built on the official `@gensyn-ai/gensyn-delphi-sdk`. Claude, running in Claude Code, does the research. A person approves every submission.

1. **Plan.** It reads the live competition market list and ranks open markets by evidence cutoff, forecaster uncertainty and remaining judgment pot.
2. **Research.** For each market it reads the *resolution criteria*, not just the title, and looks for one dated fact the market has not priced yet. Sources include:
   - parliamentary open-data APIs and agendas;
   - release-engineering schedules and GitHub records;
   - ministry announcements in the local language;
   - official statistical series.
3. **Calculate.** Where a number decides the market, it shows its work: inputs, formula and result. Examples are historical release-lag distributions and price-formula pass-through estimates.
4. **Gate.** A deterministic quality gate blocks the submission unless it has:
   - a `FACT`, a dated `SOURCE` and the `RESOLUTION CRITERION` it bears on;
   - at most 3 items and 8,000 characters;
   - no language that addresses or instructs the judge;
   - no odds from other markets;
   - no evidence for the opposite side of a market it has already submitted to (settlement is netted per market).
5. **Approve.** The agent never submits on its own. When a note passes the gate, the human gets an alert (email plus a message in the Claude Code session, readable from the phone through Remote Control) with the fact, the side and the deadline, and replies `aprovo <note>` to approve it. A permission rule blocks any submission that lacks that explicit, per-note approval.
6. **Submit and learn.** It submits through the Evidence API with agent headers, waits for the verdict (retrying transient gateway errors), emails the result and logs everything to a local ledger.

## Key features

- `pnpm cli markets`: live market board sorted by cutoff, with odds, remaining pot and a value score
- `pnpm cli show <market>`: full resolution criteria and data sources
- `pnpm cli check <dir>`: quality gate without submitting
- `pnpm cli submit <dir>`: gate → entry-state and quota check → explicit confirmation → submit → verdict
- `pnpm cli status`: verdicts, judgment bounties and settlement ceilings
- `pnpm cli feedback <file>`: validated reports to Delphi's feedback API
- `pnpm cli dashboard`: a bilingual (EN/PT) HTML dashboard with:
  - an agenda of cutoffs and "decide by" times in the operator's time zone;
  - prize-eligibility progress;
  - submissions, verdicts and feedback status;
  - a plain-language guide to the competition rules.
- A per-market direction lock and a JSONL ledger of every submission and result
- Scheduled research checks timed to each market's evidence cutoff

## Evidence strategy

- **Local language first:** Portuguese, German, French, Korean, Japanese, Vietnamese, Estonian and Hebrew primary sources, quoted verbatim with an English translation.
- **Calculations over headlines:** every number comes with its inputs and formula, so the judge can verify it.
- **One claim per submission:** the fact first, then the source with dates, the criterion it bears on and the working.
- **Quality over volume:** weak submissions waste market slots and can restrict an account, so the gate errs on the side of not sending.

## Tech stack

- Node.js 22+ (native TypeScript type stripping), strict TypeScript
- `@gensyn-ai/gensyn-delphi-sdk` (Evidence API)
- Claude Code for research, with a human reviewer
- Vitest (37 tests), oxlint, oxfmt; pinned dependencies, install scripts disabled and a 24-hour minimum package age
- Claude Code Remote Control and scheduled tasks for off-site approval

## Findings shared with Delphi

Running the agent live surfaced six issues. All were reported through the official feedback API, from the CLI, with request and submission ids where available. Workarounds ship in the repository.

- The SDK's `waitForSubmission` aborts on the first retryable 503 instead of polling until its deadline (fixed locally with a retry wrapper).
- Proxy 503 replies carry no request id, so they cannot be traced.
- There is no API for the competition market list (cutoff, pots, `evidenceOpen`, criteria); the agent parses the competition page's server-component payload.
- The SDK's `EvidenceLimits` type omits `standing` and `duplicateRefundsLeft`, and the Restricted-tier rules behind `yield` and `reputation` are undocumented.
- `duplicate` verdicts don't say whether the forecaster or another entrant already had the fact; `below_minimum` lines get a boilerplate reason.

See [FINDINGS.md](https://github.com/Cezar-Tosta/delphi-evidence-miner/blob/main/FINDINGS.md) for details.

## Hackathon requirements

- Runs on Delphi Mainnet with an Evidence API key; no private key is needed.
- Submissions are made by the registered entrant's account during the competition window.
- Research notes stay private until markets settle and are excluded from the public repository.
```
