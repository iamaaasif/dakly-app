# AI credit pricing

How much the AI agent costs Dakly per credit and per chat, and the pack prices, credits per taka and plan allowances that follow. All prices here are proposals until Asif approves them. The code reads them from one const (see [Where the numbers live](#where-the-numbers-live)), so a change is one edit until the admin panel can hold them.

Inputs: [model eval results](../../packages/core/src/ai-eval/model-eval/candidate-prices.ts) (model prices, checked 2026-11-21), the live reply eval, [billing plan](../features/07-payments-and-billing.md).

## Inputs

| Input                     | Value                                                                    | Source                                                                     |
| ------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| USD to BDT                | 124.35 (planning rate 125)                                               | Bangladesh Bank weighted average, 8 November 2026                          |
| Nagad fee                 | 1.3% of the payment                                                      | A third-party comparison site; confirm in Dakly's Nagad merchant agreement |
| VAT                       | Ignored (decided: top-ups carry `vatPoisha: 0`)                          | Billing plan decision 3                                                    |
| Target gross margin       | 65% on the worst unit, 75% or more on the blended mix                    | Proposal                                                                   |
| `reply`, `fast`, `vision` | `gpt-6-luna`: input $0.10, cached $0.01, output $0.50 per million tokens | `ai.config.ts`                                                             |
| `writer`, `handwriting`   | `gpt-6.1-terra`: input $1.00, cached $0.05, output $5.00 per million     | `ai.config.ts`                                                             |
| Embedding                 | `text-embedding-3-large`: $0.13 per million tokens                       | `ai.config.ts`                                                             |
| Transcribe                | `gpt-4o-transcribe`: $0.006 per minute of audio                          | `candidate-prices.ts`                                                      |

## Formula

```
callCostUsd = inputTokens x ((1 - cachedShare) x inputPrice + cachedShare x cachedPrice) + outputTokens x outputPrice
unitCostUsd = sum of callCostUsd over the calls the unit makes
unitCostTaka = unitCostUsd x fxRate
creditCostTaka = unitCostTaka / creditsPerUnit
netPerCreditTaka = packPriceTaka x (1 - gatewayFee) / credits
margin = 1 - creditCostTaka / netPerCreditTaka
```

## Cost of each unit

Measured numbers come from the live reply eval. Rows marked "assumed" have no eval yet; re-measure them from `ai_runs` after the first month and replace them.

| Unit                                | Calls and tokens                                                  | Cost in USD   | Cost in taka | Basis    |
| ----------------------------------- | ----------------------------------------------------------------- | ------------- | ------------ | -------- |
| Chat reply                          | 12,000 input at 92% cached, 200 output (1.7 tool rounds in total) | 0.000306      | 0.038        | Measured |
| Classify                            | `fast` tier, per chat                                             | 0.000070      | 0.009        | Measured |
| Relevance judge                     | 1,500 input at 80% cached, 50 output, once per chat               | 0.000067      | 0.008        | Assumed  |
| **Chat (reply + classify + judge)** | One AI chat window                                                | **0.000443**  | **0.055**    |          |
| Product photo read                  | `vision` tier                                                     | 0.00017       | 0.021        | Measured |
| Voice note (6 seconds)              | `gpt-4o-transcribe`                                               | 0.00058       | 0.072        | Measured |
| Ask Dakly answer                    | 8,000 input at 80% cached, 400 output, 2 rounds, `reply` tier     | 0.000848      | 0.105        | Assumed  |
| Content draft (post, campaign)      | 2,000 input uncached, 500 output, `writer` tier                   | 0.004500      | 0.560        | Assumed  |
| Khata page scan                     | 2,000 input (image and prompt), 800 output, `handwriting` tier    | 0.006000      | 0.746        | Assumed  |
| Search (embedding)                  | About 15 tokens                                                   | under 0.00001 | under 0.001  | Measured |

Cross-check: the reply row gives $0.31 per 1,000 chats, close to the measured $0.29. Embeddings are too small to bill; they are not a credit.

Today the allowance is one unit for each of these, so a Khata scan costs Dakly about 14 times a chat but takes the same credit. At the current design prices that loses money on content and scans (see the sensitivity table).

## Proposal 1: weight credits by cost

Keep one pool of credits, as the design shows, but charge a number of credits per unit:

| Unit            | Credits | Cost per credit (taka) |
| --------------- | ------- | ---------------------- |
| Chat window     | 1       | 0.055                  |
| Photo or voice  | 1       | 0.021 and 0.072        |
| Ask Dakly       | 2       | 0.053                  |
| Content draft   | 5       | 0.112                  |
| Khata page scan | 5       | 0.149                  |

Blended cost per credit, using the design's usage mix (62% chat, 32% posts and campaigns, 6% segments and Ask): about **0.073 taka** weighted, against 0.220 taka if every unit were 1 credit.

## Proposal 2: pack prices and credits per taka

Keep the design's prices. They hold the margin once credits are weighted.

| Pack               | Price | Credits | Taka per credit | Margin on the blended mix | Margin on the worst unit (scan) |
| ------------------ | ----- | ------- | --------------- | ------------------------- | ------------------------------- |
| Small              | 400   | 1,000   | 0.40            | 81%                       | 62%                             |
| Medium             | 1,850 | 5,000   | 0.37            | 80%                       | 59%                             |
| Large              | 3,500 | 10,000  | 0.35            | 79%                       | 57%                             |
| Custom (every 100) | 100   | 250     | 0.40            | 81%                       | 62%                             |

Margins are after the Nagad fee and before server, support and tax costs. Rules: minimum 200, step 100, maximum 20,000 per purchase, credits never expire.

Lowest price that still gives 65% on the blended mix is 0.21 taka per credit; the packs are well above it, which leaves room for the 3x usage growth the sensitivity table covers.

## Proposal 3: plan allowances

Allowances use the design numbers, now counted in weighted credits. Cost is the allowance fully used at the blended cost.

| Plan    | Price a month | AI credits | Cost if fully used (weighted) | Margin on plan price | Cost if 1 credit per unit |
| ------- | ------------- | ---------- | ----------------------------- | -------------------- | ------------------------- |
| Starter | 1,490         | 500        | 37                            | 97%                  | 110                       |
| Growth  | 3,490         | 2,000      | 146                           | 96%                  | 439                       |
| Pro     | 7,990         | 8,000      | 585                           | 93%                  | 1,757                     |

Plan prices cover more than AI (inbox, orders, support), so AI at 3 to 7% of the price leaves room. The plan allowance is the part Dakly gives away; the top-up packs are where the 79 to 81% margin applies.

## Sensitivity

Margin on the Large pack (0.35 taka per credit) with weighted credits, by USD to BDT rate (rows) and by how much real cost exceeds the table above (columns: longer prompts, more tool rounds, a dearer model):

| USD to BDT | 1x  | 2x  | 3x  | 5x   |
| ---------- | --- | --- | --- | ---- |
| 120        | 80% | 59% | 39% | -2%  |
| 124.35     | 79% | 58% | 37% | -6%  |
| 130        | 78% | 56% | 34% | -11% |
| 135        | 77% | 54% | 31% | -15% |

The same table with 1 credit per unit and the Small pack (0.40 taka): 44% at 1x and negative from 2x. This is why weighting is part of the proposal.

Reading it: the margin stays above 50% up to about 2x cost. Review the numbers when usage per chat passes 2x the measured tokens, or when the reply tier moves to `gpt-6.1-terra` (about 7x the reply cost in the model eval, which would break the margin).

## Where the numbers live

The plan catalogue stores the AI credit allowances per billing period in `plans.limits.ai_credits`. The top-up configuration in `packages/contracts/src/pricing.ts` sets the default pack prices and the custom rate. Finance and super admins can override fixed pack prices and edit plan allowances on `/pricing`. Credit weights live in `packages/contracts/src/plan-pricing.ts`.

## To confirm

1. The Nagad merchant rate (1.3% is unconfirmed).
2. Credit weights (1, 2, 5, 5). They change what the design calls "one credit per unit".
3. The assumed costs for Ask Dakly, content and Khata scans, after one month of `ai_runs` data.
4. Whether the design's 500, 2,000 and 8,000 allowances stay.
