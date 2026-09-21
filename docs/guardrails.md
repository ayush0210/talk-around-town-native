# ENACT Content Guardrails

There was previously no single document describing this — the rules exist only as code, split across ENACT's backend. This is the canonical reference. Update it whenever a guardrail changes.

Guardrails operate in three layers: **scope** (what the user can even ask about), **universal tip constraints** (baked into every generated tip, not user-configurable), and **output sanitization** (cleanup applied after the LLM responds).

## 1. Scope guardrails — which topics are allowed

**Live path:** `talk-around-town-backend/utils/strictDomains.js` (`isStrictlyInScope`)

- All tips must fall into exactly one of 4 domains: **Language Development, Early Science Skills, Literacy Foundations, Social-Emotional Learning**.
- A query must reference a child (name, age ≤ 5, or a term like "toddler"/"my daughter") to be in scope at all.
- Anything outside those domains is rejected before it reaches the model, with a canned `REJECTION_MESSAGE`.

**Not currently live:** `talk-around-town-backend/utils/parentingGuardrails.js` defines a much broader classifier (`classifyParentingQuery` / `validateParentingQuery`) that blocks adult content, violence, drugs, politics, finance, gambling, career advice, hacking, medical/legal advice, self-harm, and out-of-age queries, plus a `TIPS_SYSTEM_PROMPT`. **None of this is wired into any live code path today** — it's imported once in `personalizationService.js` but never called. This is a real gap: the live route only enforces the narrower 4-domain scope check above, not this broader block-list. Flagging as a known issue, not fixed as part of this change.

## 2. Universal tip constraints — applied to every user automatically

These used to be optional checkboxes in the personalization survey ("Under five minutes", "No materials needed", "Examples of words to say"). They're important enough that every user should get them regardless of what they picked, so they've been moved out of the survey and hard-coded directly into the LLM prompt in `talk-around-town-backend/services/personalizationService.js` (both `generateTipsStreamNDJSON`, the live streaming path, and the legacy `generateTipsWithAI` REST path):

- **Under 5 minutes.** Every tip must be doable in one short sitting.
- **No special materials.** Only things a family already has on hand, or nothing at all.
- **A concrete implementation example.** The tip's `details` field must contain an actual example of how to do it in the moment — an exact phrase to say, or the specific first step — not a generic explanation.
- Age-appropriate for 0–5 years, specific and actionable.
- No medical, sleep, eating, potty-training, discipline, legal, logistics, or screen-time advice.

The remaining survey questions (learning focus, developmental goals, activity texture like "active and playful" vs. "calm and quiet") stay as genuine per-user personalization, since they meaningfully differ by family rather than being universally true.

## 3. Output sanitization

`talk-around-town-backend/utils/parentingGuardrails.js` → `sanitizeTipText()`, called on every generated tip in `personalizationService.js` before it reaches ENACT's client:

- Any URL → `[link removed]`
- Contact info (phone numbers, "DM me"/"text me"/"call me" phrasing, social-handle mentions) → `[contact removed]`
- Profanity / harassment language → `[language removed]`

This does **not** catch medical/financial advice or PII beyond phone numbers and social handles — that's handled by the scope guardrails in section 1, not sanitization.

## Known gaps (not addressed in this change)

- The broader `parentingGuardrails.js` classifier is dead code — only the narrower 4-domain check in `strictDomains.js` is actually enforced live.
- The `/api/personalization/survey` save endpoint (`talk-around-town-backend/routes/personalization.js`) currently destructures fields that don't match what the frontend sends and hardcodes preference columns to `'[]'` on save — so `contentPreferences`/`developmentalGoals` answers are not currently persisted or reaching the prompt. See [personalization-flow.md](./personalization-flow.md) for details. The universal constraints in section 2 are unaffected by this bug since they no longer depend on survey data at all.
