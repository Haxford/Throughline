# Throughline — Product Requirements

> The layer between your course and the exam.

Status: pre-Stage 0. Last updated: 2026-08-02.

---

## 1. What this is

Throughline is a paid AI tutor for IT certifications. It sits **on top of** whatever course a learner
is already taking — Professor Messer, Udemy, Jeremy's IT Lab, a college module — and does the part
those courses structurally cannot do: find the specific things *you* don't understand, teach those
things Socratically, and keep them in your head until exam day.

Phase 2 extends the same machinery to practical AI/ML engineering. Phase 3 adds foundational dev
content as support material only.

### The observed behaviour we are serving

Jack is studying CCNA 200-301. He watches a course, hits something he doesn't get, and opens a
general-purpose AI to have it explained. That loop already exists, unprompted, and it is badly
served:

| What Jack does now | Why it fails him |
|---|---|
| Watches a linear course | Doesn't adapt. Same content whether he knows it or not |
| Asks ChatGPT to explain | No syllabus. Doesn't know what's on the exam or what he's forgotten |
| | Unstructured — explains, then the conversation ends and nothing is retained |
| | Gets technical detail wrong often enough to matter, and states it confidently |
| Buys a question bank | Tests him. Doesn't teach him. A wrong answer reveals the right one |

Throughline is that loop, done properly: anchored to real published objectives, with verified
content, memory of what you've forgotten, and an honest readiness estimate.

### One-sentence differentiators (the feature test)

Every feature must survive: *"are we clearly better at this than the alternative, and can we say why
in one sentence a learner would understand?"*

- **vs NotebookLM (free):** "It can summarise the notes you give it. It doesn't know the exam, and it
  doesn't know what you've forgotten."
- **vs question banks:** "They tell you the answer. We tell you why you got it wrong."
- **vs CertMaster ($319+):** "Same objectives, adapts to you, about a tenth of the price."
- **vs free YouTube courses:** "We're not replacing your course. We're the thing that makes it
  stick."

---

## 2. Users

**Primary — the self-study candidate.** Working or studying, paying for their own exam voucher,
using a mix of free and cheap resources, anxious about whether they're actually ready. Has already
consumed a course and has known gaps.

**Secondary — the returner.** Passed one cert, coming back for the next. The cross-course learner
model is the reason they don't churn between exams.

**Not our user (yet):** corporate/employer-funded cohorts (different buying process), and
experienced professionals taking CISSP/CISA (they buy differently and are deliberately late in the
catalogue).

---

## 3. Core loop

```
pick a course
  → diagnostic (short, honest, not a full mock exam)
    → study plan weighted to real exam domain percentages
      → lessons
        → Socratic tutor for whatever doesn't land
          → spaced repetition (FSRS)
            → practice exams
              → weak-area report
                → feeds back into the plan
```

The loop is closed. Every wrong answer, every tutor session, every lapsed flashcard updates the
learner model, which reweights the plan. That compounding is the subscription's justification.

---

## 4. Content model — course-agnostic from day one

```
course
  └── domain            (exam-weighted, e.g. N10-009 Domain 1 = 23%)
       └── objective    (verbatim reference to the published objective)
            └── topic   (the atomic unit of teaching)
                 ├── lesson         prose, worked examples
                 ├── flashcards     FSRS-scheduled
                 ├── questions      MCQ / multi-select / PBQ archetype
                 ├── tutor_card     ~450 tokens, verified, cacheable — the tutor's retrieval
                 ├── hint_ladder    pre-generated, 3–4 rungs, absorbs ~40% of tutor turns
                 └── exercise       Phase 2 — code, run in Pyodide or locally
```

A CompTIA domain, a Cisco module and a FastAPI chapter are **the same shape**. This is not a
convenience; it is the core architectural bet.

**Rule:** adding a certification is a content job plus a human review pass. **Zero new application
code.** Course-specific code means the model has failed. With a 60+ exam backlog, that failure
compounds faster than anything else in the plan. See `docs/BUSINESS-PLAN.md` §build order — Stage 5
(CCNA) is the deliberate test of this.

Every content row carries `course_version`. Exam versions retire (N10-009 ~2027); a retiring version
is **superseded, never edited in place**.

---

## 5. Priority features

### 5.1 Socratic tutor — an explicit phase state machine

Not a chat window with a system prompt. A state machine with fixed phases and a fixed misconception
vocabulary.

```
ATTEMPT   → learner tries; no help given yet
DIAGNOSE  → classify the error against a fixed misconception vocabulary
HINT      → walk the pre-generated hint ladder, one rung at a time
CONFIRM   → learner restates or re-attempts; only then does the phase close
```

Design constraints:

- The model **never** free-associates a diagnosis. It selects from a closed vocabulary per topic
  (e.g. `confuses_broadcast_with_network_address`, `off_by_one_host_count`,
  `applies_classful_boundary`). Anything outside the vocabulary is dropped, not coerced.
- Retrieval is the pre-generated `tutor_card` for the topic — verified, ~450 tokens, cacheable. **No
  live RAG at tutor time.** Context size is therefore constant, which is what makes the unit
  economics predictable.
- ~40% of turns are served entirely by the hint ladder with no model call at all.
- At 90% of the global monthly spend cap, the tutor auto-degrades to hint-ladder-only and says so
  plainly.

### 5.2 Gap-first onboarding — the wedge

"I did a course. I'm stuck on X." must be a **first-class entry point**, equal to "start Network+
from the beginning".

Flow: free-text description of the gap → mapped to objectives (constrained classification against the
real objective list, not free generation) → a short targeted plan → straight into tutor or lessons.
Never forces a full diagnostic first.

This is the behaviour we actually observed. It is the acquisition path, not a settings-menu feature.

### 5.3 Exam simulation

Faithful to the real exam's shape. N10-009 reference implementation:

| Property | Value |
|---|---|
| Duration | 90 minutes |
| Questions | 90 max |
| Passing score | 720 / 900 scaled |
| Domain weights | 1: 23% · 2: 20% · 3: 19% · 4: 14% · 5: 24% |
| PBQ | Archetypes, not the real thing — subnetting, config-matching, ordering, drag-and-place |

Scoring is **always labelled "estimated"**. Everywhere, in the UI, without exception. We do not have
IRT calibration and will not pretend to. Overclaiming readiness is both a trust failure and a legal
exposure (see `docs/LEGAL.md`).

### 5.4 Cross-course progress

The learner model persists across courses and compounds. Someone who learned the OSI model for
Network+ does not re-learn it from zero for CCNA — shared topics carry their FSRS state across.

This is the single strongest argument for a subscription rather than a one-off purchase, and it is
only possible because of the course-agnostic content model.

### 5.5 Procedural generators

Deterministic, infinite, provably correct question generation for anything with computable answers.

**Subnetting first** — generate a network + mask, compute the answer in code, never ask a model.
Infinite practice, zero generation cost, zero hallucination risk, and a free correctness verifier for
model-generated content in the same area.

Follows: VLSM, wildcard masks, binary/hex conversion, port/protocol recall, cable/standard matching,
IPv6 abbreviation.

---

## 6. Verification and trust

Generated content is **not trusted**. Before anything is served:

1. **Deterministic verifiers** — subnetting maths, port/protocol facts, standards numbers checked
   programmatically. 100% pass required.
2. **Constrained JSON generation** — `response_format: json_object`, validated against a fixed
   schema and vocabulary. Out-of-vocabulary values are dropped, not coerced.
3. **Plagiarism gate** — n-gram similarity against source material, so items are provably original.
   This is a legal requirement, not a nicety (see `docs/LEGAL.md` §exam content).
4. **Human review** — ~1,200 items per cert, ~14h. The real bottleneck of the whole business.
5. **Provenance trail** — every item records its source objective, generating model, prompt version,
   verifier results and reviewer.

---

## 7. Code execution (Phase 2)

| Approach | Use | Cost |
|---|---|---|
| **Pyodide** (in-browser) | Python incl. NumPy, pandas, scikit-learn | £0 — runs on the learner's machine |
| **Judge0 CE** (self-hosted) | Where a real filesystem or non-Python runtime is needed | ~£5–10/mo VPS |
| **Local + test harness** | PyTorch and anything else Pyodide can't run | £0 |

**PyTorch will not run under Pyodide.** That content ships as local exercises with a downloadable
test harness, and we say so rather than pretending otherwise.

---

## 8. Explicitly not building

| Not building | Why |
|---|---|
| Network / CLI simulator | Packet Tracer exists and is free. Enormous build, no advantage |
| Live RAG at tutor time | Breaks constant-context economics; pre-generated `tutor_card` is better and verified |
| Fine-tuning | Cost and maintenance with no demonstrated gain over constrained prompting |
| Multi-agent tutors | Latency and cost multiplier; the state machine is the actual product |
| Native mobile apps | Responsive web first. Revisit only with revenue |
| IRT calibration | Requires a response volume we won't have. Hence "estimated" everywhere |
| RPG gamification | FSRS streaks and honest progress are enough. Points are a distraction |
| General dev courses (JS/React/Python basics) | freeCodeCamp gives it away free. No answer to the feature test |
| Lab-dependent exam prep (CCIE, OSCP, RHCE, CKA/CKS) | The exam *is* the lab. Prose cannot substitute. We teach the theory underneath and say plainly that this is not exam prep |

---

## 9. Success criteria by stage

| Stage | Gate |
|---|---|
| 1 | Day-3 return rate from 10–15 real students. **Fewer than 3 of 15 → stop and reassess before building the tutor.** Agreed in advance |
| 2 | 50 real tutor transcripts read by hand. No metric substitutes for this |
| 3 | Deterministic verifiers 100%; 50 items hand-checked against official objectives |
| 4 | Stripe test-mode: subscribe → entitled; cancel → ends at period end; refund → revoked; webhook idempotent under retry; correct VAT by country |
| 5 | **CCNA added with zero new application code.** If not, the architecture has failed and is fixed before any further cert |

---

## 10. Open questions

- Diagnostic length — long enough to be useful, short enough not to be the reason people bounce. Test
  at Stage 1.
- How much of the free tier is enough to demonstrate value without removing the reason to pay.
  Current line: Domain 1 lessons, flashcards, 1 quiz/day, 15 lifetime tutor turns.
- Whether gap-first onboarding converts better than course-first. Instrument both from Stage 1.
