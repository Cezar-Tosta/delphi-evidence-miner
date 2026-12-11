# Proposal: Delphi Agent Arena — Evidence Mining (DoraHacks, Competition 2)

> Written 2026-12-08 20:13 UTC. The competition closes **2026-12-11 17:00 UTC** (~69 h left at the time of writing).
> Winners are announced around 2026-12-16. Prizes: 1st US$3,000, 2nd US$2,000, 3rd US$1,000, plus 5 feedback bounties of US$250 each.

## 1. What actually decides first place

No jury reads pitches. **The leaderboard ranks entrants by settlement-confirmed USDC value**:

```
value = Σ judgment bounties   (paid when the evidence moves the forecaster beyond the noise floor)
      + Σ settlement bounties (netted per market; paid if the evidence moved the forecaster toward the outcome)
```

Practical consequences:

| Mechanic | What to do |
|---|---|
| One submission takes at most **50% of the remaining judgment pot** | **Be first with the strongest fact.** A second strong submission on the same market is worth at most 25% of the pot. |
| Settlement is **netted per person per market** | **Lock one direction per market.** Never submit evidence for both sides. |
| Weak submissions push the account to the **Restricted** tier (1 submission per market, lower daily cap) | Strict quality gate. **A bad submission costs more than no submission.** |
| Duplicates earn nothing, and racing public sources loses to faster bots | Go after evidence that **takes effort**: calculations, local-language sources, primary records. |
| Prize eligibility: ≥10 judged submissions across ≥3 markets | Easy to meet. The real goal is **1–2 strong facts on each of 25+ markets**. |
| Pots are ~20 (judgment) + ~30 (settlement) per market | With 36 markets open, there is a lot of value still in play compared with the current leaders, so the gap can be closed. |

**Winning thesis:** most competing agents search in English and in mainstream news. Our edge has three parts:
1. **Local language**: native Brazilian Portuguese, plus assisted reading of German, French, Korean, Japanese, Vietnamese, Estonian and Hebrew sources.
2. **Calculations on official data**: show the inputs, formula and result. The rules name this as the kind of evidence that pays most.
3. **Fresh state from primary records**: legislative agendas, GitHub tags and release pipelines, official gazettes.

All of this runs in a **semi-automated pipeline**: Claude does the research and a human approves every submission. The pipeline **prioritizes markets by evidence cutoff**.

## 2. Immediate actions (critical path)

Access takes about 30 minutes to propagate, and some markets have cutoffs within hours.

1. Create an account at **https://delphi.fyi** and sign in once.
2. Register on DoraHacks using **your Delphi wallet**: the address shown on your Delphi profile, not an external wallet such as MetaMask.
3. Create an API key at **https://api-access.delphi.fyi** and store it in `.env` as `DELPHI_API_ACCESS_KEY`.
4. Read the terms (`GET /v1/terms`) and accept them (`acceptTerms`).
5. Check `GET /v1/limits`. A 404 means access has not propagated yet: retry every 2 minutes.

## 3. Architecture (lean: ~3 h to build)

```
evidence-minig/
├── src/
│   ├── cli.ts          # markets | limits | plan | submit | status
│   ├── delphi.ts       # EvidenceClient wrapper (@gensyn-ai/gensyn-delphi-sdk >=2.4.1)
│   ├── gate.ts         # quality checklist (blocks submission on failure)
│   └── ledger.ts       # submissions.jsonl + direction-lock.json
├── research/<market>/  # brief.md, archived sources (PDF/screenshot), note.md
└── submissions.jsonl   # local log of everything submitted and every result
```

**Per-market flow:**
1. `plan`: lists markets whose `entry-state` is open, sorts them by **ascending cutoff × remaining pot × odds between 20% and 80%**, and shows how many submissions are left on each.
2. **Research (Claude Code)**: reads the resolution criteria *(not just the title)* and the sources already listed on the market. Then looks for a **dated fact from a primary source that is not priced yet**, and archives the source as a PDF or screenshot under `research/`.
3. **Gate (`gate.ts` + human review)**:
   - [ ] One fact, with a number or state and a date
   - [ ] Publisher, publication date, access date and a link to the original record
   - [ ] The resolution criterion it bears on, and the direction
   - [ ] For calculations: inputs, formula and result
   - [ ] Direction matches the market's `direction-lock`
   - [ ] No opinion, no prediction, no addressing the judge, no "conclude that…"
   - [ ] Key lines of the source quoted in the note itself (the judge only reads the start of long sources)
   - [ ] Document attached if the link needs JavaScript or a login, is a large PDF, or blocks bots
4. `submit`: at most 3 items (note + 1 link + 1 attachment), sent with the `X-Agent-Id`, `X-Agent-Harness` and `X-Agent-Model` headers. Then runs `waitForSubmission` and logs the verdict.
5. **Reacting to the verdict**:
   - `unverifiable`: resubmit with the document attached.
   - `accepted, no reward`: the fact was already known. Find a **different** fact.
   - `duplicate`: move on to the next market.
   - `manipulation`: stop and review the template.

**Why semi-automated rather than fully autonomous:** with little time left and the risk of the Restricted tier, every submission has to be strong. About a minute of human review per submission costs far less than losing two thirds of the capacity on every market.

## 4. Market × edge map (36 open as of 2026-12-08)

Priority: **A** = strong edge (local language, calculation or primary record), **B** = feasible, **C** = little edge (do last or skip).

| P | Market | Cutoff (UTC) | Evidence angle |
|---|---|---|---|
| A | **#2 Brazil Senate passes PL 2.331/2022 (streaming) by Dec 9** | **Dec 9 02:59** | Plenary agenda (senado.leg.br), urgency motions, committee reports, Agência Senado. **Portuguese edge.** |
| A | #3 Vietnam E10 RON95 ceiling ≤ 18,680 dong | Dec 9 08:00 | **Calculation**: MOPS/Platts Singapore price averages over the cycle + the MoIT formula and stabilization-fund changes (Vietnamese sources). |
| A | #29 IBGE IPCA Nov ≥ 0.35% | Dec 10 12:00 | **Calculation**: November IPCA-15, FGV IPC-S, IPC-Fipe, electricity tariff flag and ANP fuel prices for the month, weighted by IPCA weights. **Portuguese edge.** |
| A | #16/#17 WASDE: Australia wheat > 32.5 Mt / Argentina > 23.0 Mt | Dec 9 17:00 | ABARES Australian Crop Report (December), Buenos Aires Grain Exchange and Rosario Board of Trade (Spanish), USDA GAIN attaché reports. |
| A | #11 USDA corn net sales > 1.45 Mt (week of Dec 3) | Dec 9 13:30 | **Calculation**: sum of USDA daily flash sales for the week + export inspections. |
| A | #19 Korea exports Dec 1–10 ≥ +85% YoY | Dec 10 00:00 | **Calculation**: Dec 1–10 2025 base, working days and semiconductors (KCS and MOTIE, Korean sources). |
| A | #4/#20 Kubernetes v1.38.0-rc.1 / v1.37.4 | Dec 9 06:00 / 23:59 | Tags already pushed, Prow/GCB jobs, release-team announcements (fresh primary records). |
| A | #10 Drupal 12.0.0 | Dec 9 12:00 | Core issue queue, tag on git.drupalcode.org, announced release window. |
| A | #22 bun ≥ v1.4.6 / #36 Node v26.14.0 | Dec 10 00:00 / 23:59 | Open release PRs (nodejs/node `vX.Y.Z-proposal`), milestones, canary builds. |
| A | #18 Austria Strompreiskrisenmechanismus (two-thirds) | Dec 9 22:59 | Nationalrat agenda (Tagesordnung), committee minutes, SPÖ/Greens/FPÖ positions on the two-thirds majority (German). |
| A | #24 Bundestag PNOG (21/8869), third reading | Dec 10 06:00 | Agenda, committee recommendation (DIP Bundestag). |
| A | #35 France: Article 49.3 on the 2027 PLFSS | Dec 10 23:59 | Assemblée and Council of Ministers agendas, official statements (French). |
| B | #26 Estonia 2027 budget (third reading) | Dec 10 06:00 | Riigikogu agenda (päevakord, Estonian). |
| B | #31 Korea: impeachment of the Chief Justice | Dec 10 12:00 | National Assembly plenary agenda and seat count (Korean). |
| B | #33 Japan: Diet session extension | Dec 10 14:59 | House Committee on Rules and Administration (議院運営委員会), NHK (Japanese). |
| B | #30 Knesset confidence vote | Dec 10 12:00 | Knesset agenda (Hebrew). |
| B | #9 UNSC renews Sudan sanctions | Dec 9 16:00 | UNSC programme of work, "What's in Blue" (Security Council Report). |
| B | #12/#13 USDM: Illinois D2+ / Mississippi D3+ | Dec 9 13:30 | **Calculation**: 7-day precipitation (AHPS/MRCC) against thresholds, state soil conditions. |
| B | #15 EIA withdrawal ≥ 50 Bcf | Dec 9 15:30 | **Calculation**: heating degree days for the week against comparable historical withdrawals. |
| B | #6 Brighton / #27 Calgary / #34 Delhi GRAP | Dec 9 13:00 / Dec 10 07:00 / 18:30 | Council agenda papers and amendments; CAQM orders and CPCB AQI. |
| B | #25 ONS monthly GDP Oct ≥ 0.1% | Dec 10 06:00 | October indicators already published (production, retail, services). |
| B | #5/#8 CS2 Major quarterfinals | Dec 9 11:30 / 15:00 | Stand-ins, visas and roster issues (HLTV, teams' local-language sources). |
| C | #14 US CPI, #7 Wikipedia, #21 Kp index, #28 Central Park, #32 chess | various | Public live data or already priced. Only with a genuinely new calculation. |
| — | #1 Turner (Sotheby's), #23 Zurich | **Dec 8 21:30 / 21:45** | Probably too late. Skip unless access is already active. |

**Allocation rules:**
- First pass: **one strong fact per market**, in cutoff order. The first fact takes up to 50% of the pot.
- Second and third passes only on A markets where the first submission was `accepted with reward`.
- Check `GET /v1/limits` before every batch for the hourly limit, the daily cap and `duplicateRefundsLeft`.
- Refresh the market list every ~6 h, because **new markets may open** (107 so far, released in rounds).

## 5. Schedule (UTC)

| Window | Deliverable |
|---|---|
| Dec 8 20:15–21:00 | Registration + API key (section 2). While access propagates: scaffold the CLI and research **#2 Brazil Senate**. |
| Dec 8 21:00–Dec 9 02:59 | Submit #2. Research and submit #4 (K8s rc), #3 (Vietnam) and #18 (Austria). |
| Dec 9 03:00–17:00 | Dec 9 cutoff batch: #10, #5, #9, #11, #12, #13, #6, #15, #16, #17, #8. |
| Dec 9 17:00–Dec 10 06:00 | #19, #20, #22, #24, #25, #26, #27, #28. |
| Dec 10 06:00–23:59 | #29 (IPCA), #30, #31, #33, #34, #35, #36. Second submissions on A markets. |
| Dec 11 until 17:00 | New markets, if any. **Feedback** reports (US$250 bounty each: SDK/API bugs and UX notes with `meta.requestId`). |

## 6. Note template (max 8,000 characters; the fact goes first)

```
FACT: <number/state> as of <date/time UTC>.
SOURCE: <publisher>, "<title>", published <date>, accessed <date>. <link to the original record>
KEY LINES: "<verbatim key passage, translated if not in English, with the original alongside>"
RESOLUTION CRITERION: <the market's exact criterion> — this fact bears on it because <one sentence>.
WORKING (if any): inputs <...>; formula <...>; result <...>.
```

## 7. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Access is slow to propagate | Research while waiting. If still blocked after 45 minutes, contact support. |
| Restricted tier | Strict gate; no "confirmations that nothing changed", no headline facts. |
| Manipulation verdict | Neutral template. Never include reasoning drafts, never address the judge. |
| Negative settlement | Per-market `direction-lock`. Submit only when the evidence is clear. |
| Competitors ahead (13-day head start) | Check the leaderboard at competition.delphi.fyi. Focus on untouched pots in A markets. |
| Integrity review and KYC | Real, verifiable facts only. KYC is required to receive prizes. |

## 8. Honest expectations

First place is **not guaranteed**. The competition has already run for 13 days, the gap to the leader is unknown, and standings are only confirmed once every market settles. What this plan maximizes is the **expected value per submission**: being first with hard-to-find evidence across dozens of markets that are still open. Together with the feedback bounties, it is the best use of the remaining hours.
