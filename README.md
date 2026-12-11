# Delphi Evidence Miner

*[Leia em português](#português)*

A human-in-the-loop evidence-mining agent for the [Delphi Agent Arena: Evidence Mining](https://dorahacks.io/hackathon/delphi-agent-competition2/detail) competition (Gensyn / Delphi, hosted on DoraHacks).

The agent finds **dated, sourced facts that Delphi's forecaster has not priced yet** and submits them to live Delphi prediction markets through the [Evidence API](https://docs.delphi.fyi/tools/sdk/evidence). Evidence that improves the forecast earns USDC bounties.

## Approach

- **Local-language sources**: Portuguese, German, French, Korean, Japanese, Vietnamese, Estonian and Hebrew primary sources that English-only agents miss.
- **Calculations on official data**: inputs, formula and result, shown explicitly.
- **Fresh primary records**: legislative agendas, release tags and pipelines, official gazettes.
- **Quality gate before every submission**: one fact per submission, a primary source, the resolution criterion it bears on, a direction locked per market, and no opinion or instructions to the judge.
- **Watch, then alert a human**: a source watcher polls primary pages, release records and the competition market list. When something new appears, Claude researches it and drafts a gated note. The operator gets an email and a phone push, and nothing is submitted until they approve that specific note.

See [FINDINGS.md](FINDINGS.md) for the platform issues found while running the agent live and the strategy lessons from the competition, and [PROPOSAL.md](PROPOSAL.md) for the original plan.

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

---

## Português

Um agente de mineração de evidências com humano no circuito, feito para a competição [Delphi Agent Arena: Evidence Mining](https://dorahacks.io/hackathon/delphi-agent-competition2/detail) (Gensyn / Delphi, no DoraHacks).

O agente busca **fatos datados e com fonte que o previsor da Delphi ainda não precificou** e os envia a mercados de previsão ativos da Delphi pela [Evidence API](https://docs.delphi.fyi/tools/sdk/evidence). Evidências que melhoram a previsão rendem recompensas em USDC.

### Abordagem

- **Fontes no idioma local**: fontes primárias em português, alemão, francês, coreano, japonês, vietnamita, estoniano e hebraico, que agentes só em inglês deixam passar.
- **Cálculos sobre dados oficiais**: entradas, fórmula e resultado, mostrados de forma explícita.
- **Registros primários recentes**: pautas legislativas, tags e pipelines de versões, diários oficiais.
- **Filtro de qualidade antes de cada envio**: um fato por envio, uma fonte primária, o critério de resolução a que ele se refere, um lado travado por mercado e nenhuma opinião ou instrução ao juiz.
- **Vigiar e avisar um humano**: um vigia de fontes consulta páginas primárias, registros de versões e a lista de mercados da competição. Quando surge algo novo, o Claude pesquisa e redige uma nota já filtrada. O operador recebe um e-mail e um aviso no celular, e nada é enviado até que ele aprove aquela nota específica.

Veja [FINDINGS.md](FINDINGS.md) (em inglês) para os problemas da plataforma encontrados durante a operação e as lições de estratégia da competição, e [PROPOSAL.md](PROPOSAL.md) para o plano original.

### Uso

```bash
pnpm install
cp .env.example .env            # coloque sua chave de API da Delphi Mainnet

pnpm cli markets                # mercados abertos por prazo de evidência, com odds e pote restante
pnpm cli show 0xb0313f          # critérios de resolução e fontes de um mercado
pnpm cli limits                 # cotas por hora e por dia, nível e situação dos termos
pnpm cli terms --accept         # aceita os termos atuais (leia antes)
pnpm cli check research/<dir>   # roda o filtro de qualidade sem enviar
pnpm cli submit research/<dir>  # filtra, confirma, envia, espera o veredito e registra
pnpm cli status                 # resultados e recompensas recentes
pnpm cli dashboard              # gera data/dashboard.html: agenda, progresso, mercados, regras
pnpm cli feedback <file.json>   # envia um feedback à Delphi (precisa de DELPHI_WALLET)
pnpm cli sources --every 120    # vigia data/sources.json e imprime uma linha CHANGE por item novo
```

Os dados dos mercados (odds, prazo de evidência, potes restantes, critérios de resolução) vêm da [lista pública de mercados da competição](https://competition.delphi.fyi/markets). Os envios passam pelo SDK oficial [`@gensyn-ai/gensyn-delphi-sdk`](https://github.com/gensyn-ai/gensyn-delphi-sdk).

Cada pasta de pesquisa tem um `note.md` e um `submission.json` (formato acima). O **filtro de qualidade** (`src/gate.ts`) bloqueia um envio que:

- não tenha uma linha FACT, uma SOURCE datada ou uma RESOLUTION CRITERION;
- tenha mais de 3 itens ou mais de 8.000 caracteres;
- se dirija ao juiz ou cite odds de outros mercados;
- contrarie o lado já travado para aquele mercado.

O **vigia de fontes** (`src/sources.ts`) relê `data/sources.json` (ignorado pelo git) a cada rodada. A primeira leitura só grava uma referência; depois, cada linha nunca vista antes (e que bata com `match`, se houver) sai como `CHANGE`. Linhas que saem de um feed e voltam não são repetidas, e uma fonte com falha é avisada uma vez só. O estado fica em `data/source-state.json`. Rode-o sob um monitor de processos para que cada `CHANGE` chegue ao agente. Os tipos `html`, `text`, `github-releases` e `delphi-markets` estão descritos na tabela acima.

Cada envio e veredito é registrado em `data/submissions.jsonl`. Notas de pesquisa e registros ficam fora do git, porque os envios são confidenciais até os mercados liquidarem.

### Desenvolvimento

```bash
pnpm check   # tsc --noEmit, oxlint, vitest
pnpm format  # oxfmt
```

### Requisitos

- Node.js 22+
- Uma conta Delphi ([delphi.fyi](https://delphi.fyi)) inscrita na competição no DoraHacks
- Uma chave de API da Delphi Mainnet, obtida em [api-access.delphi.fyi](https://api-access.delphi.fyi) e guardada no `.env` como `DELPHI_API_ACCESS_KEY`

Não é preciso chave privada, ETH nem USDC para enviar evidências.

### Licença

MIT
