# Throughline — Operations & Production Readiness

Status: pre-Stage 0. Last updated: 2026-08-02.

This is the section an earlier draft was missing entirely. Nothing here is optional before taking
money.

---

## 1. Tax — selling worldwide from launch

We chose worldwide sales knowingly. That choice has real, ongoing admin cost. This section states the
obligation first, then how much of it Stripe actually removes.

### The obligations

| Jurisdiction | Rule | Practical effect at launch |
|---|---|---|
| **EU** | VAT due from the **first sale** to an EU consumer. **No threshold.** | Register for **Non-Union OSS** in a single member state as a UK company; file **quarterly** |
| **UK** | VAT registration required at **£90k** turnover | Not applicable for a long time. Monitor |
| **US** | State sales tax follows **economic nexus** thresholds — commonly **$100k or 200 transactions** per state | Early sales won't trip these. Must be monitored, not ignored |
| **Elsewhere** | Australia, Canada, Norway and others run their own digital-services regimes with varying thresholds | Monitor via Stripe threshold alerts |

The critical one is the EU: there is **no small-seller threshold** for cross-border digital services.
One €19 sale to a consumer in Ireland creates a filing obligation.

### Stripe Tax — Basic vs Complete

**Correction to an earlier draft:** it stated that Stripe Tax does not file returns. That is true of
**Tax Basic** only. Stripe also sells **Tax Complete**, which does handle registrations and filings
in 90+ countries. The trade is cost, not capability.

| | **Tax Basic** | **Tax Complete** |
|---|---|---|
| Price | 0.5% of taxed volume (~10p on £19), or $0.50/txn via API | **~£70/mo** for VAT + GST (confirmed with Stripe, 2026-08), tiered by registrations/filings |
| Calculates + collects correct VAT by country | Yes | Yes |
| Monitors thresholds and warns you | Yes | Yes |
| Registers you (incl. EU OSS) | **No — you do it** | Yes |
| Prepares and files returns | **No — you do it** | Yes |
| Effect on break-even | ~2 subscribers | ~6 subscribers |

### Decision

**Start on Tax Basic. Self-register for EU Non-Union OSS. Self-file quarterly.**

At launch volumes a quarterly OSS return is a short form, and £70/mo is nearly three times the entire
rest of the infrastructure combined.

**The switch trigger is jurisdiction count, not subscriber count.** An earlier draft said "switch at
~30 subscribers"; at the confirmed £70/mo that reasoning does not survive contact with the
arithmetic:

| Subscribers | Revenue | Tax Basic (0.5%) | Tax Complete | Complete as % of revenue |
|---|---|---|---|---|
| 30 | £570 | £2.85 | £70 | **12.3%** |
| 100 | £1,900 | £9.50 | £70 | 3.7% |
| 150 | £2,850 | £14.25 | £70 | 2.5% |

At 30 subscribers Complete costs ~£67/mo more than Basic to save roughly one short quarterly return —
about 0.7 hours a month, i.e. paying ~£95/hour for admin relief while turning over £570. That is the
wrong trade.

**Revised decision: stay on Tax Basic while the only obligation is a single EU OSS return.** Move to
Tax Complete when **either**:

1. A **second regime** goes live — first US state nexus, or AU/CA/NO/etc. crossing a threshold. Going
   from one quarterly form to several filings on different calendars is where the flat fee earns its
   keep; **or**
2. Subscribers pass **~150**, where £70 is under 3% of revenue and the risk of a missed filing costs
   more than the fee.

Whichever comes first. Threshold alerts in Stripe are what make trigger (1) visible, and they work on
Tax Basic.

Either way, the **legal obligation stays with the company**. Stripe is a service provider, not a
filing agent of record.

Tax Complete pricing confirmed directly with Stripe at **~£70/mo for VAT + GST** (2026-08). Re-confirm
before switching — it is tiered by number of registrations and filings, so the figure rises as
jurisdictions are added.

### Note on record

UK-only for the first few months would remove nearly all of the above and could be opened up at any
time. Worldwide was chosen deliberately. Budget real calendar time for registration and quarterly
filing — it is not a five-minute job the first time.

### Recurring tax calendar

| Cadence | Task |
|---|---|
| Quarterly | EU Non-Union OSS return (self-filed on Tax Basic) |
| Monthly | Review Stripe threshold alerts — US state nexus, AU/CA/NO/etc. **A second live regime is the Tax Complete trigger** |
| Annually | UK VAT threshold check (£90k); ICO fee renewal (~£52) |
| On 2nd regime, or ~150 subs | Switch to Tax Complete |

---

## 2. Security

Non-negotiable, from Stage 0.

- **Row-level security on every user-owned table.** Default policy is owner-read-only. RLS is written
  in the same migration as the table, never bolted on afterwards.
- **Secrets in environment only.** Never committed. `.env` is gitignored in both repos from the first
  commit; a pre-commit secret scan is in place.
- **Rate limiting** on auth routes and on **any route that costs money**. Upstash Redis.
- **Email confirmation before first inference.** A confirmed email is the entry price for anything
  that costs us money.
- **Server-side entitlement checks only.** A single `requireEntitlement()` choke point at the top of
  every cost-incurring route. **Not middleware, not UI** — middleware gets bypassed by route changes
  and UI gates are decorative.
- Service-role keys never reach the client. Content generation runs server-side or in CI only.

### Security verification (Stage 0 and repeated at Stage 4)

- Attempt cross-user reads with RLS enabled from a second authenticated session. **Confirm denial.**
- Confirm entitlement checks cannot be bypassed client-side — call the route directly with a free-tier
  token.

---

## 3. Observability

| Concern | Tool | When |
|---|---|---|
| Errors | **Sentry** (free tier) | Stage 1 |
| Request logging | Structured, correlation-ID per request | Stage 1 |
| Uptime | External monitor on `/api/health` | Stage 1 |
| **Cost** | **`/admin/costs`** — cost per user per day, inference spend vs revenue, cap headroom | Stage 2 |
| Job outcomes | `job_runs` table + webhook notification on every content job | Stage 0 |

`/admin/costs` is not a nice-to-have. It is the instrument that tells us whether the entire unit
economics thesis in `docs/BUSINESS-PLAN.md` is true. It ships with the tutor, not after it.

---

## 4. Cost controls

| Control | Mechanism |
|---|---|
| Per-user cap | Atomic `reserveTurn` before any model call. **Zero rows returned → model is never invoked** |
| Counters | Monotonic, in **Postgres, not Redis**. Redis is a cache, not a ledger |
| Free-tier cap | 15 **lifetime** tutor turns. Max lifetime cost of a fraudulent free account: **£0.006** |
| Global cap | Monthly spend ceiling. At **90%**, auto-degrade to pre-generated hint ladder only, and say so |
| Kill switch | Manual global disable of live inference. Product stays usable — lessons, flashcards, exams, hint ladders all work without a model |
| Context | Constant-size. Pre-generated ~450-token `tutor_card`. **No live RAG** |

### Cost verification (Stage 2)

- Simulate **200 accounts × 15 turns**. Confirm total spend **< £2**.
- Prove that `reserveTurn` returning zero rows prevents the model call — not "logs a warning",
  *prevents*.
- Trip the kill switch. Confirm graceful degradation, not an error page.

---

## 5. Backups and disaster recovery

- **Supabase point-in-time recovery** (paid tier) — in place **before real users**, i.e. before Stage 1
  ships.
- **Weekly content export** to object storage. Content is the expensive asset (14h human review per
  cert); code is replaceable.
- **A documented restore procedure that has actually been tested once.** An untested restore procedure
  is a hypothesis, not a backup.

---

## 6. Support

- A **monitored inbox** with a **stated response window** published on the site. One working day is
  achievable at launch volumes; promise only what's achievable.
- A **documented refund policy** honouring the **14-day digital-services cancellation right** (see
  `docs/LEGAL.md`).
- A **public changelog.** Cheap, and it is the strongest signal that a small product is alive.

---

## 7. Analytics

Minimal, purposeful. Every metric must be able to change a decision.

| Metric | Why |
|---|---|
| **Activation:** first flashcard review completed | The earliest signal the product did anything for them |
| **Retention:** day-3 / day-7 / day-30 cohorts | Day-3 is the **Stage 1 gate** — fewer than 3 of 15 → stop |
| **Free → paid conversion funnel** | Tells us whether the free tier is a surface or a substitute |
| **Tutor turns per active user** | Both an engagement signal and the cost driver. Watch both readings |

Gap-first vs course-first onboarding is instrumented separately from Stage 1 — we do not know which
converts better and should not guess.

---

## 8. Content lifecycle

Exam versions change. N10-009 retires around 2027; cloud exams refresh yearly.

- Content is **data**, with a `course_version` on every row.
- A retiring version is **superseded, never edited in place**. Learners mid-study on the old version
  keep coherent material; new learners get the new version.
- Provenance travels with the item: source objective, generating model, prompt version, verifier
  results, reviewer, review date.
- Deprecation is announced in the changelog with a date, not discovered by learners.

A 60+ cert catalogue means this is a **permanent maintenance load**, not a one-off build cost. Plan
review capacity accordingly.

---

## 9. Accessibility

Keyboard navigation and sane contrast **from the start**. Cheap now, expensive to retrofit. Specific
minimums:

- All interactive elements reachable and operable by keyboard; visible focus states.
- WCAG AA contrast on text and UI controls.
- Semantic headings and landmarks; form inputs labelled.
- The tutor and flashcard loops — the two highest-frequency interactions — verified with a screen
  reader before Stage 4.

---

## 10. Pre-launch checklist (Stage 4 gate)

- [ ] Ltd formed; ICO registration paid
- [ ] Terms of Service, Privacy Policy, cookie consent live
- [ ] Processor agreements documented (Supabase, OpenRouter, Stripe, Resend)
- [ ] EU Non-Union OSS registration complete — **before first EU sale**
- [ ] Stripe Tax Basic enabled; VAT applies correctly by country in test mode
- [ ] Stripe test-mode lifecycle verified: subscribe → entitled; cancel → ends at period end; refund →
      revoked; webhook idempotent under retry
- [ ] Supabase PITR enabled; restore procedure tested once
- [ ] RLS cross-user read denial confirmed
- [ ] Entitlement bypass attempt fails
- [ ] Kill switch tested; degraded mode verified usable
- [ ] Sentry, uptime monitor, `/admin/costs` all live
- [ ] "Estimated readiness" wording present everywhere a score appears
- [ ] Trademark disclaimer live; no vendor logos anywhere
- [ ] Support inbox monitored; response window published; refund policy published
- [ ] Changelog published
