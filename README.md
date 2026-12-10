# Delphi Evidence Miner

A human-in-the-loop evidence-mining agent for the [Delphi Agent Arena: Evidence Mining](https://dorahacks.io/hackathon/delphi-agent-competition2/detail) competition (Gensyn / Delphi, hosted on DoraHacks).

The agent finds **dated, sourced facts that Delphi's forecaster has not priced yet** and submits them to live Delphi prediction markets through the [Evidence API](https://docs.delphi.fyi/tools/sdk/evidence). Evidence that improves the forecast earns USDC bounties.

## Approach

- **Local-language sources**: Portuguese, German, French, Korean, Japanese, Vietnamese, Estonian and Hebrew primary sources that English-only agents miss.
- **Calculations on official data**: inputs, formula and result, shown explicitly.
- **Fresh primary records**: legislative agendas, release tags and pipelines, official gazettes.
- **Quality gate before every submission**: one fact per submission, a primary source, the resolution criterion it bears on, a direction locked per market, and no opinion or instructions to the judge.
- **Watch, then alert a human**: a source watcher polls primary pages, release records and the competition market list. When something new appears, Claude researches it and drafts a gated note. The operator gets an email and a phone push, and nothing is submitted until they approve that specific note.

See [FINDINGS.md](FINDINGS.md) for platform issues found while running the agent live. Strategy lessons and the detailed write-up will be published after the competition closes on 2026-12-11.

## Usage

```bash
pnpm install
cp .env.example .env            # add your Delphi Mainnet API key

pnpm cli markets                # open markets ranked by evidence cutoff, with odds and remaining pot
pnpm cli show 0xb0313f          # resolution criteria and data sources for one market
pnpm cli limits                 # hourly and daily quotas, tier and terms status
pnpm cli terms --accept         # accept the current terms (read them first)
pnpm cli check research/<dir>   # run the quality gate without submitting
pnpm cli submit research/<dir>  # gate, confirm, submit, wait for the verdict and log it
pnpm cli status                 # recent results and bounties
pnpm cli dashboard              # write data/dashboard.html: agenda, progress, markets, rules
pnpm cli feedback <file.json>   # send one feedback entry to Delphi (needs DELPHI_WALLET)
pnpm cli sources --every 120    # watch data/sources.json, print one CHANGE line per new item
```

Market data (odds, evidence cutoff, remaining pots, resolution criteria) comes from the public [competition market list](https://competition.delphi.fyi/markets). Submissions go through the official [`@gensyn-ai/gensyn-delphi-sdk`](https://github.com/gensyn-ai/gensyn-delphi-sdk).

Each research directory holds a `note.md` and a `submission.json`:

```json
{ "market": "0x…", "direction": "yes", "note": "note.md", "links": ["https://…"], "files": ["source.pdf"] }
```

The **quality gate** (`src/gate.ts`) blocks a submission that:

- is missing a FACT, a dated SOURCE or a RESOLUTION CRITERION line;
- has more than 3 items or more than 8,000 characters;
- addresses the judge or quotes other markets' odds;
- contradicts the direction already locked for that market.

The **source watcher** (`src/sources.ts`) reads `data/sources.json` (git-ignored) again on every round:

```json
[{ "id": "node-dist", "market": "0x…", "url": "https://…", "kind": "html", "match": "v26\\.1[4-9]" }]
```

| kind | what it reports |
|---|---|
| `html` | new text lines on a page or RSS feed (scripts, tags and the feed build time are stripped) |
| `text` | new lines in a plain-text file |
| `github-releases` | new tags from the GitHub releases API |
| `delphi-markets` | new competition markets and odds changes (pot changes are left out) |

The first fetch only records a baseline. After that, each line not seen before, and matching `match` if one is set, is printed as `CHANGE`. Lines that leave a feed and come back are not reported again. A failing source is reported once. State is kept in `data/source-state.json`. Run it under a process monitor so each `CHANGE` line reaches the agent.

Every submission and verdict is logged to `data/submissions.jsonl`. Research notes and logs are git-ignored, because submissions stay private until their markets settle.

## Development

```bash
pnpm check   # tsc --noEmit, oxlint, vitest
pnpm format  # oxfmt
```

## Requirements

- Node.js 22+
- A Delphi account ([delphi.fyi](https://delphi.fyi)) registered for the competition on DoraHacks
- A Delphi Mainnet API key from [api-access.delphi.fyi](https://api-access.delphi.fyi), stored in `.env` as `DELPHI_API_ACCESS_KEY`

No private key, ETH or USDC is needed to submit evidence.

## License

MIT
