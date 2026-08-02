# Throughline — Services & Costs

Status: pre-Stage 0. Last updated: 2026-08-02.

---

## 1. The list

| Service | Cost | When | Notes |
|---|---|---|---|
| **Vercel Pro** | **£0 — already held** | Now | Existing account covers it. **Hobby would not be licensed for commercial use** |
| **Domain** | ~£12/yr | Now | Must not contain a vendor mark — see `docs/LEGAL.md` §1 |
| **Supabase Pro** | $25/mo | **Before real users** | Free tier **pauses after 7 days** of inactivity; PITR requires paid |
| **OpenRouter credits** | ~£20 to start | Stage 2 | Content generation < £7/cert; the rest is tutor inference |
| **Stripe** | 1.5% + 20p | Stage 4 | UK card rates |
| **Stripe Tax Basic** | 0.5% of taxed volume | Stage 4 | ~10p on a £19 sale |
| **Sentry** | Free tier | Stage 1 | Sufficient at launch volumes |
| **Resend** (email) | Free → $20/mo | Stage 1 | Free tier covers launch; transactional only |
| **Upstash Redis** | Free tier | Stage 2 | Rate limiting. Cache, **never** the budget ledger |
| **Judge0 VPS** | ~£5–10/mo | **Phase 2 only** | Self-hosted CE. Not needed until code exercises ship |
| **ICO fee** | £52/yr | Before launch | |
| **Companies House** | £50 one-off | Before revenue | Ltd formation |
| **EU Non-Union OSS registration** | Free to register; **self-filed quarterly** | **Before first EU sale** | See `docs/OPERATIONS.md` §1 |
| *Stripe Tax Complete* | *~£70/mo (VAT + GST)* | *Deferred — 2nd tax regime, or ~150 subscribers* | *Confirmed with Stripe 2026-08. Tiered by registrations/filings* |
| *Accountant* | *~£50–100/mo* | *Deferred — once revenue justifies it* | |

---

## 2. Cost by stage

| Stage | Monthly run rate | What's added |
|---|---|---|
| 0 | ~£1 | Domain only (amortised). Supabase free tier is fine — no real users yet |
| 1 | ~£21 | Supabase Pro (PITR before real users), Sentry free, Resend free |
| 2 | ~£21 + inference | OpenRouter credits (one-off top-ups), Upstash free |
| 3 | ~£21 + inference | No new services |
| **4 (launch)** | **~£25** | Stripe + Stripe Tax Basic (variable, ~1.7% + 20p + 0.5% per sale) |
| 5 | ~£25 | No new services — content only |
| 6 (Phase 2) | ~£30–35 | Judge0 VPS |

**~£25/mo at launch**, down from an earlier estimate of ~£70 — because Vercel Pro is already paid for
and Tax Complete is deferred.

**Break-even ≈ 2 subscribers** at £19/mo. (≈6 if Tax Complete were adopted at launch — it would nearly
quadruple fixed costs on its own, which is why it isn't.)

The **£400 available is ample.** Most of it stays unspent until there are payers.

---

## 3. Deliberate deferrals

| Deferred | Trigger to adopt |
|---|---|
| **Stripe Tax Complete** (~£70/mo) | A **second tax regime** going live (US state nexus, AU/CA/NO), **or ~150 subscribers**. Not a subscriber count alone — at 30 subs it would be 12% of revenue to save one short quarterly form. See `OPERATIONS.md` §1 |
| **Accountant** (~£50–100/mo) | When revenue makes self-filing a poor use of time, or at first year-end with real revenue |
| **Judge0 VPS** | Phase 2 — first exercise that needs a real filesystem or a non-Python runtime |
| **Resend paid** | When free-tier send limits are actually hit |
| **Paid acquisition** | Not until retention numbers justify it. At forecast volumes, not soon |
| **Native mobile** | Revenue-gated. See `docs/PRD.md` §8 |

---

## 4. Notes on specific choices

**Vercel Pro** — already held, so £0 marginal. Worth recording *why* it's needed anyway: the Hobby
tier is not licensed for commercial use, so a paid tier would have been required regardless.

**Supabase Pro before real users, not after.** Two reasons, both hard: the free tier **pauses a
project after 7 days** of inactivity (unacceptable once anyone but us depends on it), and
point-in-time recovery is paid-tier only. PITR must exist before Stage 1 ships to 10–15 students.

**OpenRouter rather than a direct provider.** Model portability. If a cheaper or better model appears
mid-build, switching is a config change, not a migration. Content generation is a one-off cost per
cert (<£7); the recurring spend is tutor inference, which is capped globally and per user.

**Upstash Redis is a cache and a rate limiter — never the budget ledger.** Budget counters are
monotonic in Postgres. A dropped Redis write that loses a rate-limit token is an inconvenience; a
dropped Redis write that loses a spend counter is an unbounded bill.

**Judge0 self-hosted CE rather than the managed API.** Predictable flat VPS cost instead of
per-execution billing, and Pyodide already covers most Phase 2 Python (NumPy, pandas, scikit-learn) at
zero cost in the browser. PyTorch runs under neither — that content ships as local exercises with a
test harness.

**Sentry free tier.** Error volume at launch scale will not approach the limit. Revisit if it does.

---

## 5. Payment-processing arithmetic

**Correction to an earlier draft:** it assumed VAT is collected *on top* of £19 on EU sales. For a
**B2C** sale that is wrong. EU consumer law requires the price shown to a consumer to be the final
price payable, VAT included. So on an EU sale the £19 is **inclusive** and the VAT comes out of it,
not on top of it. This materially changes contribution and must not be a launch-day surprise.

| Line | UK sale | EU sale (Germany, 19% incl.) |
|---|---|---|
| Displayed / charged | £19.00 | £19.00 |
| VAT element (remitted, never ours) | £0.00 | −£3.03 |
| **Net revenue** | £19.00 | **£15.97** |
| Stripe (1.5% + 20p) | −£0.49 | −£0.49 |
| Stripe Tax Basic (0.5% of taxed volume) | £0.00 | −£0.08 |
| Inference, typical engaged user | −£0.26 | −£0.26 |
| **Contribution** | **≈ £18.25** | **≈ £15.14** |

An EU sale is therefore worth roughly **17% less** than a UK one at the same displayed price. Rates
range from 17% (Luxembourg) to 27% (Hungary), so the haircut varies by country.

**Decision required before Stage 4:** set `tax_behavior` on every Stripe price.

- **`inclusive`** — one displayed price worldwide, margin varies by country. Simplest, and correct
  for B2C.
- **`exclusive`** — protects margin, but the consumer sees a price rise at checkout. Only defensible
  for B2B.

Take `inclusive` unless there is a reason not to, and price with the EU haircut already assumed
rather than treating UK margin as typical. Even at £15.14, contribution is ~80% and break-even is
unchanged at ~2 subscribers — the thesis survives, but the forecast should use the lower figure.

VAT collected is **never revenue** and must not appear as such in `/admin/costs` or any forecast.

Annual (£190) improves all of the above: one 20p fixed fee instead of twelve, and no monthly churn
opportunity.
