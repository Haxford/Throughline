# Throughline — Business Plan

Status: pre-Stage 0. Last updated: 2026-08-02.

---

## 1. The bet

Learners already pay for courses and already ask general AI to fill the gaps those courses leave.
Throughline productises that second half: structured remediation against a real syllabus, with
verified content and an honest readiness estimate.

The economics work because **everything identical across learners is generated once, offline,
verified, and served from Postgres at zero marginal cost**. Live inference is confined to the tutor
conversation, which has constant-size context and a hard pre-call budget reservation.

---

## 2. Competitive reality

Researched, not assumed.

| Competitor | Price | Scale | Relevance |
|---|---|---|---|
| boot.dev | $49/mo, $349/yr | 1.2M students, bootstrapped since ~2019 | Owns backend/DevOps. **No certs.** Price-ceiling proof |
| Scrimba | $24.50/mo annual | 1M+ learners, VC-backed, since 2017 | Owns interactive frontend |
| freeCodeCamp | Free | Enormous | Owns free foundational dev |
| NotebookLM (Google) | Free | — | Uploads → flashcards/quizzes. No curriculum, no exam model |
| StudyFetch / Quizlet | $8–12/mo | — | Generic; learner supplies the material |
| CertAI / LearnZapp / Vantage | Varies | — | Question banks with an AI veneer |
| CompTIA CertMaster | $319–469/cert | — | Official, expensive, static |
| Boson / Dion | $99/yr / ~$30 | — | Practice exams only |

**Correction to an earlier draft:** boot.dev does not cover IT certifications at all — it teaches
backend development. For Phase 1 it is not a competitor. Its Socratic tutor "Boots" is a
help-on-demand feature, not the core teaching loop (confirmed by a founder who uses the product).
Building the tutor **as the primary interaction** is therefore genuinely differentiated, not a copy.

### Competition is the specification, not a veto

| Incumbent | What Throughline must be demonstrably better at |
|---|---|
| NotebookLM (free) | It has no syllabus. We know the objectives, track what you've forgotten, and score exam readiness. It cannot do that at any price |
| Question banks | They test; we teach. A wrong answer produces diagnosis and a hint ladder, not a correct-answer reveal |
| CertMaster ($319+) | Adaptive, ~10x cheaper, against static official courseware |
| boot.dev / Scrimba | Not competitors in certs. In Phase 2 they have no curriculum in that space at all |
| Free YouTube courses | We're the layer on top — the thing that makes their course stick. Complement, not replacement |

**Feature test:** not "does someone else do this?" but "are we clearly better at it, and can we say
why in one sentence a learner would understand?"

**Deliberately out of scope:** general dev courses. Not because competition exists, but because
freeCodeCamp gives it away free and we'd have no answer to the test above.

---

## 3. Catalogue — a demand-ordered backlog, not a shortlist

The addressable set is 60+ exams.

| Family | Certifications |
|---|---|
| **CompTIA** (12 active) | Tech+, A+, Network+, Security+, CySA+, PenTest+, SecurityX (ex-CASP+), Linux+, Cloud+, Server+, DataSys+, DataX, Project+ |
| **Cisco** | CCST Networking, CCST Cybersecurity, CCNA, CyberOps Associate, DevNet Associate, CCNP Enterprise / Security / Data Center / Collaboration / Service Provider |
| **AWS** | Cloud Practitioner, AI Practitioner, Solutions Architect Assoc/Pro, Developer Assoc, SysOps Assoc, DevOps Pro, ML Engineer Assoc, Security Specialty |
| **Azure** | AZ-900, AZ-104, AZ-204, AZ-305, AZ-500, AI-900, AI-102, DP-900, DP-203, SC-900, SC-200, SC-300 |
| **Google Cloud** | Cloud Digital Leader, Associate Cloud Engineer, Professional Cloud Architect, Data Engineer, ML Engineer |
| **Security (vendor-neutral)** | (ISC)² CC, SSCP, CISSP; ISACA CISA/CISM; EC-Council CEH; OffSec OSCP |
| **Linux / cloud-native** | LPI Linux Essentials, RHCSA, RHCE, CKA, CKAD, CKS, Terraform Associate |

**The constraint on catalogue growth is human content review (~14h/cert) — not code and not
generation cost (<£7/cert).** So the catalogue is released one cert at a time, chosen by a rule
rather than a fixed list.

### Selection rule for the next cert

1. High volume of **self-study** candidates.
2. Published objectives detailed enough to generate from.
3. Mostly conceptual rather than lab-dependent.
4. A founder or an existing user is studying it and can review the content credibly.

### Build sequence (first four only)

- **Phase 1:** **Network+ N10-009** (founder is studying it) → **CCNA 200-301** (Jack is studying it;
  the wedge user) → **A+** (largest volume, feeds everything) → **Security+** (highest demand, DoD
  8140 approved).
- Then by the rule: cloud entry tier (AZ-900 / AWS CCP / GCP CDL), then CySA+, Linux+, associate-level
  cloud. Vendor-neutral security (CISSP, CISA) is deliberately **late** — those candidates are
  experienced and buy differently.
- **Phase 2:** practical AI/ML engineering — prompt engineering, FastAPI, local models, AI
  frameworks, pandas, data tooling. Plus the AI certs (AI-900, AI-102, AWS AI Practitioner, AWS/GCP
  ML Engineer), which sit in **both** phases and are the natural bridge.
- **Phase 3:** foundational dev (git, HTTP, languages) as **supporting** content only, not a rival
  catalogue.
- **Learning projects** span all phases: portfolio-grade, built locally, pushed to GitHub.

**Excluded:** heavily lab-dependent exams where the exam *is* the lab — CCIE, OSCP, RHCE practical,
CKA/CKS. We can teach the theory underneath; we must not claim to prepare you for them. Saying so
openly is a trust asset.

---

## 4. Pricing — one price, raised as the catalogue grows

| Tier | Price | When |
|---|---|---|
| Free | £0 | Always — Domain 1 lessons, flashcards, 1 quiz/day, 15 lifetime tutor turns |
| **Launch** | **£19/mo, £190/yr** | Network+ and CCNA |
| Target | £29–35/mo | Once multi-cert + AI/ML track ship |

Price for **what exists at launch, not the vision**. The ceiling is set by boot.dev ($49) and Scrimba
($24.50). Annual at ~10 months' price is the standard discount and is the **only** discount.

### No founding-member discount

Existing subscribers simply **keep the price they signed up at** when the list price rises. That is
standard practice, costs nothing, and delivers the same "early supporters are looked after" outcome —
without training the first cohort to expect the product to be cheap.

A separate cut-price tier permanently caps the revenue of the users most likely to stay. Grandfathering
does not.

---

## 5. Unit economics

| Line | Value |
|---|---|
| Revenue per subscriber (launch) | £19/mo |
| Inference cost, typical engaged user | ~£0.26/mo (**1.4%** of revenue) |
| Inference cost, worst case | ~£1.28/mo (**6.7%**) |
| Max lifetime cost of a fraudulent free account | **£0.006** |
| Content generation per cert | **< £7** |
| Fixed infra at launch | **~£25/mo** (Vercel Pro already held) |
| **Break-even** | **~2 subscribers** (~6 if Stripe Tax Complete were used — it is not, at launch) |

### Why the inference cost is this low

- Lessons, flashcards, questions, `tutor_card`s and hint ladders are generated **once, offline,
  verified**, and served from Postgres. Zero marginal cost per learner.
- The tutor is the only live inference, and its context is **constant-size** — a ~450-token
  pre-generated `tutor_card`, not live RAG.
- The pre-generated **hint ladder absorbs ~40% of turns** with no model call at all.
- An **atomic pre-call reservation** (`reserveTurn`) makes cap-exceedance impossible rather than
  unlikely: zero rows returned means the model is never invoked. Counters are monotonic in Postgres,
  not Redis.
- A **global monthly spend cap** auto-degrades the tutor to hint-ladder-only at 90%.

The £0.006 fraudulent-account figure is the whole free-tier abuse exposure: 15 lifetime tutor turns,
hard-capped, monotonic, non-resettable by account recycling within a session.

---

## 6. Outcome scenarios (honest)

| Scenario | Outcome | Notes |
|---|---|---|
| **Likely** | £0–500/mo | Most probable. Covers costs and a bit more |
| **Good** | £1–3k/mo within 18 months | Via community distribution and word of mouth |
| **Great** | Beyond that | Low probability |

boot.dev proves one person can reach real scale bootstrapped. It took about six years. Anyone
planning on a faster path is planning on luck.

---

## 7. Distribution — no cold outreach

- **r/CompTIA, r/ccna, study Discords the founders already belong to.** Participation as members, not
  as advertisers.
- **Free tier as SEO and word-of-mouth surface.** Domain 1 is genuinely useful on its own.
- **Founders are their own first users.** Founder 1 is studying Network+; the CCNA build is validated
  against Jack.
- Public changelog and honest "estimated readiness" positioning as trust-building content.

No paid acquisition until the retention numbers justify it, which at these volumes they will not for
a long time.

---

## 8. Capacity and build order

~20–25 hrs/week from founder 1 (weekday evenings), considerably less from founder 2. Investment
scales with paying customers; ~£400 available and most of it stays unspent until there are payers.

| Stage | Weeks | Content |
|---|---|---|
| 0 | 1–2 | Repos, docs, schema + RLS, migrations, content pipeline. Domain 1 generated + reviewed. **No UI** |
| 1 | 3–4 | Auth, lessons + flashcards UI, Sentry. **Ship to 10–15 real students.** Zero marginal cost |
| 2 | 5–7 | Socratic tutor + gap-first onboarding, budget system, `/admin/costs` |
| 3 | 8–10 | Exam engine, subnet generator, PBQ archetypes |
| 4 | 11–14 | Domains 2–5, Stripe + Stripe Tax Basic, entitlement gating, legal docs. **Paid launch** |
| 5 | 15–22 | CCNA 200-301, then A+. **No new code** — content jobs and review only |
| 6 | 23+ | Phase 2 — AI/ML track, Pyodide exercises, projects. Catalogue continues by the §3 rule |

**~14 weeks to paid launch** (up from an earlier 12 — greenfield auth/Stripe and the operations work
add two). Slippage comes from building UI before content, and from underestimating content review:
~1,200 items per cert, budget 14h of human review.

**Stage 5 is the real test of the architecture.** If adding CCNA requires application code, the
course-agnostic model has failed and must be fixed before any further cert is attempted. A 60-cert
backlog makes that debt compound faster than anything else in this plan.

---

## 9. Risks

- **Content review is the real bottleneck** — ~14h/cert of human time. Not code, not generation cost,
  not catalogue size.
- **Course-specific code is the failure mode.** Detected at Stage 5.
- **Crowded category with free incumbents.** NotebookLM is free and from Google.
- **Exam versions retire** (N10-009 ~2027; cloud exams refresh yearly). Content-as-data with
  `course_version`. A large catalogue is a permanent maintenance load, not a one-off build cost.
- **Lab-dependent exams cannot honestly be served** by generated prose. Excluded in §3.
- **PyTorch will not run under Pyodide.**
- **Worldwide sales mean worldwide tax obligations.** EU VAT from the first sale, **no threshold** —
  the UK £90k VAT threshold does not cover it, and enabling Stripe Tax is **not retroactive**. Stripe
  Tax Complete removes the admin but costs ~£70/mo; Tax Basic is cheap but leaves registration and
  quarterly filing with us. See `docs/OPERATIONS.md` §1. Chosen deliberately over a simpler UK-only
  launch.
- **Trademark misuse** is the most likely legal problem, and it **scales with the catalogue** — every
  new vendor is another set of marks to use descriptively and never as a logo. See `docs/LEGAL.md`.
- **Founder capacity is asymmetric** — 20–25 hrs/week vs considerably less. **Agree what that means
  for equity before revenue exists.** This is the most common way two-founder projects end badly, and
  it is not made easier by waiting.

---

## 10. Decisions on record

| Decision | Choice |
|---|---|
| Name | Throughline |
| Codebase | Greenfield. No reuse from `hanko` |
| Founding-member discount | **No.** One launch price; existing subscribers grandfathered on increase |
| Geography | **Worldwide from launch** (UK-only was the simpler alternative and was rejected knowingly) |
| Contracts | Checked — no IP-assignment or moonlighting restrictions for either founder |
| Vercel Pro | Already held. Not a new cost |
| Tax | Stripe Tax **Basic** at launch; self-register EU Non-Union OSS; switch to Complete (~£70/mo) on a 2nd tax regime or ~150 subs |
