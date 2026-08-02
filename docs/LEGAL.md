# Throughline — Legal

Status: pre-Stage 0. Last updated: 2026-08-02.

**This is a working document written by the founders, not legal advice.** Where it says "take
advice", take advice.

---

## 1. Highest risk — trademarks

CompTIA, Cisco, Amazon, Microsoft, Google and every other vendor in the catalogue own their marks and
enforce them.

### Permitted — nominative / descriptive use

Referring to the exam by name to describe what our product prepares you for:

- "Prep for CompTIA Network+ (N10-009)"
- "Study material for Cisco CCNA 200-301"

### Prohibited — without exception

| Prohibited | Note |
|---|---|
| Vendor **logos**, anywhere | Not in the app, not in marketing, not in a favicon, not in social posts |
| Marks in the **product name** | "Throughline", never "Network+ Tutor" or similar |
| Marks in the **domain name** | Not `networkplusprep.com` or any variant |
| Any implication of **endorsement, affiliation, partnership or authorisation** | Including "official", "approved", "partner", "certified by" |
| Vendor **colour/brand styling** that suggests association | Visual mimicry is still passing off |
| Marks as the dominant visual element | Descriptive use is text, at normal weight, in context |

### Required disclaimer

Present in the footer of every page and in the Terms:

> Throughline is an independent study tool. It is not affiliated with, endorsed by, authorised by or
> sponsored by CompTIA, Cisco Systems, Amazon Web Services, Microsoft, Google or any other
> certification body. CompTIA®, Network+®, Security+®, A+®, CCNA® and all other certification and
> product names are the trademarks of their respective owners and are used here descriptively only.

### This risk scales with the catalogue

Every new vendor added to the 60+ backlog is **another set of marks** to use descriptively and never
as a logo. Add a check to the content-review pass: *does any new content or marketing use this
vendor's mark in a prohibited way?*

---

## 2. Second risk — exam content

**Never reproduce real exam questions. Ever.**

Braindumps breach the candidate agreements **both founders have personally signed** and can
**invalidate their own certifications**. That is a personal as well as a corporate exposure, and it is
not worth any amount of revenue.

### Rules

1. Generate **from published objectives only.** The published objectives document is the sole
   permitted source of scope.
2. **No memory dumps, no recalled questions, no third-party braindump material** as input, ever —
   including "just to check coverage".
3. **Plagiarism gate:** n-gram similarity check against source material on every generated item, so
   items are **provably** original. This is a legal control, not a quality nicety.
4. **Provenance trail on every item:** source objective, generating model, prompt version, verifier
   results, reviewer, review date. If challenged, we can show where each item came from.
5. Human reviewers are instructed explicitly: if an item resembles a question you have seen in a real
   exam, **delete it** — do not edit it.

### Third-party course material

We are a layer on top of other people's courses. We do not ingest, copy, host or resell their
content. Learners describe their gaps in their own words; we map that to published objectives.

---

## 3. Claims and consumer protection

- **"Estimated readiness" wording everywhere** a score appears. We have no IRT calibration and will
  not imply we do.
- **No pass guarantees.** No "pass first time" claims. No implied pass rates we cannot evidence.
- Marketing claims about competitors must be factual and verifiable (e.g. published prices with a
  date).
- Statistics quoted about the product must be real. UK CPRs (as amended by the DMCC Act) treat
  misleading claims as an enforcement matter, not a marketing style question.

---

## 4. Before taking money

| Item | Cost | Status |
|---|---|---|
| **Ltd formation** (Companies House) | £50 one-off | Before revenue |
| **ICO registration** | ~£52/yr | Before launch |
| **Terms of Service** | — | Before launch |
| **Privacy Policy** (UK GDPR) | — | Before launch |
| **Cookie consent** | — | Before launch |
| **Documented lawful basis** for each processing purpose | — | Before launch |
| **Processor agreements** — Supabase, OpenRouter, Stripe, Resend | — | Before launch |
| **14-day cancellation right**, waivable with express consent | — | Before launch |
| **"Estimated readiness"** wording throughout | — | Before launch |
| **EU Non-Union OSS registration** | Free to register | **Before first EU sale** — see `docs/OPERATIONS.md` |

---

## 5. Data protection specifics (UK GDPR)

| Purpose | Lawful basis | Notes |
|---|---|---|
| Account and authentication | Contract | — |
| Delivering lessons, scheduling reviews, learner model | Contract | Core service |
| Payment processing | Contract / legal obligation | Stripe as processor |
| Tutor conversation content sent to a model provider | Contract | Disclosed plainly in the Privacy Policy |
| Error monitoring (Sentry) | Legitimate interests | LIA documented; PII scrubbed |
| Product analytics | Legitimate interests / consent | Minimal, no third-party ad tech |
| Marketing email | Consent | Separate opt-in, never bundled with signup |

Additional commitments:

- **Sub-processor list published** and kept current: Supabase (hosting/DB), OpenRouter + underlying
  model providers (inference), Stripe (payments/tax), Resend (transactional email), Vercel (hosting),
  Upstash (rate limiting), Sentry (errors).
- **International transfers** — several sub-processors are US-based. Rely on the UK Extension to the
  EU-US Data Privacy Framework or the UK IDTA/Addendum as applicable; record which, per processor.
- **Data subject rights**: export and deletion must be implementable, not aspirational. Deletion
  removes the learner model; content rows are ours and are unaffected.
- **Retention**: account data for the life of the account plus a stated wind-down period; tutor
  transcripts retained only as long as needed for the learner model and quality review, with the
  period stated.
- **Children**: 16+ only, stated in the Terms. We do not knowingly serve under-16s.
- **Breach procedure**: documented, with the 72-hour ICO notification window noted and an owner named.

---

## 6. Terms of Service — points that must be covered

- Subscription terms, renewal, and how cancellation works (access to period end).
- **Grandfathering commitment**: existing subscribers keep the price they signed up at when the list
  price rises. This is a stated promise in `docs/BUSINESS-PLAN.md` and should be honoured in the
  Terms.
- 14-day cancellation right for digital services, and the express-consent waiver where immediate
  access is requested.
- No pass guarantee; "estimated readiness" disclaimer.
- Acceptable use — no scraping, no bulk export, no resale of generated content.
- Trademark disclaimer (§1).
- Governing law: England & Wales. Note that this does **not** override mandatory consumer protections
  in an EU consumer's home country.
- Liability limitation, to the extent permitted — which against consumers is limited.

---

## 7. Accessibility

Not currently a hard legal duty for a small private UK company selling B2C, but:

- It becomes one the moment we sell to a public-sector or education buyer.
- The **European Accessibility Act** applies to e-commerce services sold to EU consumers from June
  2025. We sell to EU consumers. Treat WCAG 2.1 AA as the target, not a stretch goal.
- Retrofitting is expensive. See `docs/OPERATIONS.md` §9.

---

## 8. Founder agreement — do this before revenue

Founder capacity is asymmetric: ~20–25 hrs/week vs considerably less. Contracts have been checked and
neither founder has IP-assignment or moonlighting restrictions.

What is **not** yet settled and must be, in writing, **before revenue exists**:

- Equity split, and whether it reflects the capacity asymmetry.
- **Vesting with a cliff.** Standard for a reason.
- What happens if one founder stops contributing.
- IP assignment **to the company** from both founders.
- Decision-making on spend and on direction.
- Exit / buyout terms.

This is the most common way two-founder projects end badly. It gets harder to negotiate the more the
project is worth, and it is worth nothing right now — which makes now the cheapest possible moment to
do it.
