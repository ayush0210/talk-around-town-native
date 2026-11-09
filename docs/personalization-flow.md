# Personalization: End-to-End Flow

This describes what actually happens **today**, live, when a parent asks ENACT for tips. See [guardrails.md](./guardrails.md) for the content rules referenced below.

> **Two separate survey systems exist — don't confuse them.**
> `PersonalizationSurvey.tsx` (the old, per-**user** "learning focus / current
> goals" wizard) is what "Known issues" below describes: its answers still
> don't reach the model (unfixed, unchanged, and no longer wired into
> Settings). It's superseded, present in the codebase but unused.
>
> The current, working survey is `PersonalizationScreen.tsx` (the per-**child**
> accordion: favorites / skills-in-progress), reachable from
> Settings, the first-login flow, the in-feed card, and the quarterly review.
> Its answers ARE stored server-side (`talk-around-town-backend`'s
> `child_personalization_profiles` table) and DO reach the model — see
> "Child personalization (new)" below for exactly how. See that backend
> repo's `docs/child-personalization.md` for the full architecture.
>
> **IRB update:** a third question, "Support needs" (developmental delays/
> disabilities), was removed from this survey — it is medical information
> this study is not approved to collect. It is no longer rendered, saved,
> transmitted, or used for personalization anywhere in the app.

## The short answer: where is personalization actually happening?

Two separate mechanisms, and it's worth being precise about which is which:

1. **What's sent per request** — the question, the content focus toggled on, and which child it's about. Straightforward, request-scoped, covered in the sections below.
2. **A learning layer underneath that** — every time a parent likes or dislikes a tip, ENACT's backend converts that tip's text into a numeric "fingerprint" (an AI embedding) and blends it into a running preference profile for that parent. Liked tips pull the profile toward themselves; disliked tips push it away. When new tips are generated, ENACT fingerprints each one too and compares it to the profile with the same math — plus how well it matches the question actually asked.

**The learning layer is real and already running** — the profile is genuinely built from real like/dislike history, and a comparison score is computed for every AI-generated tip. But today that score is **computed and attached, not yet acted on**, for the main tip-generation path: it doesn't decide which tips get shown or in what order there, and ENACT doesn't display it. It *does* already actively decide things in one place: whenever the AI doesn't produce enough on-topic tips and ENACT tops up from previously-saved database tips, that fallback list is filtered and ranked by exactly this scoring. So the like/dislike signal is real, already shaping part of ENACT, and switching it on for the primary AI-generated tips is the piece that remains.

## What goes to ENACT's backend per request

Three things travel with every tip request:

1. **The question itself** — whatever the parent typed or said.
2. **Content focus** — the learning area(s) they've turned on in Content Selection (Language / Literacy / Early Science / Social-Emotional). This is a simple on/off toggle, separate from the survey.
3. **Which child it's about** — ENACT automatically attaches the child's name and age to the question before sending it, so the model knows who it's for without the parent typing it.

ENACT's backend then adds a fourth thing on its own, the same for every request:

4. **The house rules** — every tip must take under 5 minutes, need no special materials, stay in one of the 4 learning areas, be age-appropriate (0–5), and include one concrete example of how to actually do it (an exact phrase to say, or the first step) — never a generic explanation.

## How ENACT's backend works (plain language)

When a parent sends a question, ENACT opens a live connection to the server and hands it the three things above. The server does four things, in order:

1. **Checks it's in bounds.** Is this actually a question about a young child, in one of the 4 learning areas? If not, it's turned away before anything is generated.
2. **Writes instructions for the AI.** It combines the house rules (always the same) with the parent's chosen focus area and the child's details (varies per request) into one instruction message.
3. **Asks the AI model for 3 tips**, and streams them back one at a time as they're ready, rather than waiting for all three. As each one comes back, the server also fingerprints it and scores it against the parent's preference profile (see above) — today that score rides along but doesn't change what's shown.
4. **Checks each tip before it's shown.** Every tip is scanned to strip out any stray links, contact info, or inappropriate language, and confirmed to actually be in an allowed learning area — only then does it appear on the parent's screen.

Separately, whenever a parent taps like or dislike on any tip, that updates their preference profile immediately — this is the part of personalization that's already fully live, independent of the request above.

## Step by step (technical)

### 1. Frontend builds the request (`MainScreen.tsx`)

- The child's name/age is appended to the query text (e.g. `"...query...\nChild: Priya: 2 years old"`, or `"...query... (Focus on: Priya: 2 years old)."` when resolved via the child-disambiguation modal).
- `contentPreferences` is read from `AsyncStorage` (written by the Content Selection screen, which `PreferencesCard.tsx` links to) and sent alongside.
- Both are sent over a WebSocket as `{type: 'start', prompt, contentPreferences, generateMode: 'hybrid'}`.

### 2. Backend receives and checks scope (`talk-around-town-backend/index.js`)

- Runs `isStrictlyInScope(prompt, ...)` — rejects anything outside the 4 domains or not about a child ≤ 5.
- Also looks up a `user_survey_responses` row for context. In practice this currently contributes nothing (see "Known issues" below), so today it has no real effect on the prompt.

### 3. Backend builds the prompt (`personalizationService.js` → `generateTipsStreamNDJSON`)

- Combines the query (question + child details) with the universal house rules and the content-focus constraint into one instruction message sent to OpenAI (`gpt-4o-mini`), which streams back one JSON tip object per line.

### 4. Each streamed tip is fingerprinted and scored (`personalizationService.js`)

This is the embedding/preference-profile engine — the part that answers "where is personalization actually happening":

- `index.js` kicks off `buildGeneratedTipScoringContext(userId, query)` (`personalizationService.js:1868`) alongside the generation call. It embeds the query text with OpenAI's `text-embedding-3-small`, loads the user's stored `preference_embedding` from `user_preference_profiles`, and builds a **dislike centroid** — the averaged embedding of every tip this user has disliked (joined from `user_tip_interactions` + `tip_embeddings`).
- For each tip streamed back, `scoreSingleGeneratedTip(...)` (`personalizationService.js:1920`) embeds that tip's own text, then computes three cosine similarities: against the query (`query_relevance`), against the user's preference profile (`personal_match`), and against the dislike centroid. The final `similarity_score` is `0.65 × query_relevance + 0.35 × personal_match − 0.25 × max(0, dislike_similarity)` (weights: `ON_TOPIC.LAMBDA_*`, `personalizationService.js:52-62`).
- **Called with `strict:false`** on this live path (`index.js:199`) — so a low score doesn't drop the tip, it's just attached as metadata (`personal_match`, `similarity_score`, `query_relevance`, `recommendationReason`) on the object sent to ENACT's client. The React Native client declares these fields on its `Tip` type but doesn't currently read, sort by, or display any of them (`MainScreen.tsx:113-115`) — so today this scoring is computed live but has no visible effect for AI-generated tips.
- The **preference profile itself is genuinely live**: `POST /api/personalization/interactions` (hit on every like/dislike tap, `TipsModal.tsx:226`, `MainScreen.tsx:1269`) calls `trackUserInteraction` → `updateUserPreferenceProfile` (`personalizationService.js:1109`), which recomputes `preference = normalize(avg(liked tip embeddings) − 0.6 × avg(disliked tip embeddings))` and stores it. Every like/dislike measurably moves this vector.
- **Where the score does act today:** if the AI stream produces fewer than 3 on-topic tips, `index.js:218` calls `getContextualPersonalizedTips(...)` to top up from previously-embedded database tips. That function (`personalizationService.js:284`) uses the identical scoring formula as a **hard filter** (drops anything below `MIN_QUERY_SIM`) and to **rank and select** the final tips — so the preference profile genuinely determines what gets shown there. The same scoring engine also backs a few legacy REST endpoints (`/enhanced-tips`, `/recommendations`) that ENACT's current client doesn't call.

### 5. Output sanitization and rendering

- Each tip is run through `sanitizeTipText()` (strips links/contact info/profanity) and checked against the allowed domains before being sent to ENACT's client.
- `TipsModal.tsx` / `TipsScreen.tsx` render `title`/`body` as the tip; `details` — guaranteed to be a concrete example — renders as the smaller line beneath it. None of the scoring fields are currently displayed.

## Child personalization (new)

Separate from everything above. `MainScreen.tsx` resolves which child a
query is about (existing `resolveChildrenFromQuery` logic) and now also
sends that child's id in the WebSocket `start` message:
`{type: 'start', prompt, contentPreferences, generateMode, childId}`.

The backend (`index.js`) re-verifies that `childId` actually belongs to the
authenticated user before using it for anything (never trusts a client-
supplied id) — an unowned or missing id is simply treated as "no
personalization context," not an error. When valid, it flows into:

- `generateTipsStreamNDJSON` — injects the child's approved favorites/
  skills as a clearly-delimited `CHILD_PROFILE` data block in
  the prompt (never as instructions — see the backend doc's "Prompt-injection
  boundary").
- `buildGeneratedTipScoringContext` / `scoreSingleGeneratedTip` /
  `getContextualPersonalizedTips` — blends a new `survey_personalization`
  term into the existing `personal_match` score (see the backend doc's
  "Ranking weights"). The `0.65/0.35/0.25` top-level formula in step 4 above
  is unchanged; only what feeds the `0.35` (personalization) term changed.

Missing survey data (no childId resolved, or the child has no saved
profile) is a complete no-op — every code path above degrades to exactly
today's existing behavior.

## Known issues (not fixed in this change)

- **Survey answers don't reach the model.** `POST /api/personalization/survey` (`routes/personalization.js`) destructures fields the frontend doesn't send and hardcodes the preference columns to `'[]'` on save. `buildSurveyContext()` always returns `''` as a result — confirmed by reading that function directly.
- **The survey-embedding blend is dead code.** A separate function, `generateSurveyEmbeddings`, used to convert survey answers into their own embeddings (stored in `survey_preference_embeddings`) and blend them into the preference profile via `updateCombinedPreferenceProfile`. It was removed from the save path in a past refactor and is no longer called from anywhere — so the preference profile today is driven purely by like/dislike interactions, not survey answers, even though the DB columns for the blended version (`survey_embedding`, `survey_weight`) still exist.
- **Per-tip scoring is inert for the main AI path.** As described in step 4, `similarity_score`/`personal_match` are computed for every AI-generated tip but not used to filter, reorder, or display anything on that path today — only on the database-fallback and legacy-recommendation paths.
