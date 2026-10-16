# Sprite pet overlay — handover

Durable record of the run that implemented spec §11 phases 1–3 of the sprite pet
overlay, on branch `feat/sprite-pet-overlay`. Written to outlive the run's
workspace (`.superpowers/`, which is gitignored and is deleted), so everything a later
reader needs is here or in the documents this one points at:

- **Plan:** `docs/superpowers/plans/2026-10-16-sprite-pet-overlay.md`
- **Spec:** `docs/superpowers/specs/2026-10-16-sprite-pet-overlay-design.md`
- **Ledger** (the full per-task narrative, verbatim — briefs, reviews, rulings,
  every fix round): `docs/superpowers/plans/2026-10-16-sprite-pet-overlay-ledger.md`

Citations below of the form `progress:NNN` — and in the plan and the source comments —
point into that ledger file at **line NNN + 12** — its header is twelve lines long.

## What shipped

**52 commits** on the branch at `faa6f73`: **29 source files** under `src/` and
`src-tauri/` (+1315/−95), 34 files counting docs (+4096/−96), measured against `main`.

Spec §11 phases 1–3, as Tasks 1–11 of the plan:

1. A sprite pet renders in the fullscreen click-through stage and idles (T1–4, T8).
2. It becomes the pointer — docked at home, following the cursor, or pinned (T5, T9)
   — with its anchor clamped so it never leaves the screen (T8's fix rounds).
3. The stats panel is reparented into the pet's rig and rides with it, hidden while
   the pet is following or pinned (T10).
4. The retired `overlay` window is gone and `App.tsx` collapses to `<Assistant />` (T11).

The art is the OpenPets MIT sheet, bundled for prototyping under
`src/assets/pets/mimo/` and **intended to be replaced** — the manifest exists so the
swap is data rather than code. It is not fully data today; see the carry-forward's
first item.

## How it was verified — and what was not

- `pnpm test` → **81 tests, 6 files**. `pnpm exec tsc --noEmit` → clean. `cargo check`
  → clean, forced with `cargo clean -p mimo` first so a cached run could not replay
  suppressed warnings (T11).
- **No agent in this run ever executed the app.** `pnpm tauri dev` is barred to
  implementers and reviewers alike; it is a human's step. Every visual claim is
  therefore on the manual checklist (Section 2), and several have never been executed
  on any engine.
- **Every CSS measurement was taken in Blink; the app ships WebKit on macOS**
  (WKWebView). The checklist's pose items are the first execution of that mechanism on
  WKWebView, not a repetition of an automated result.

## Read this first: the finding

A **Critical defect shipped and survived four reviews, a green suite and `tsc`** — the
pet's flip pairing was net-cancelling, so the pet moonwalked. It lived in JSX that a
`node`-environment suite cannot reach, which is exactly why it survived. A completeness
audit found it at the very end, and **the first fix was itself half-wrong**: its own
review caught that it repaired the run and left the sheet's six pose rows inverted.
Both are in the rulings below and in the ledger; the lesson is the carry-forward's
"Process" section.

## Addendum — what changed after this document's first draft

Section 1 quotes the ledger's first 62 rulings. Two things landed afterwards:

- **A second flip fix** at `faa6f73` ("the pet moonwalked in both directions, not just
  one"). The first fix (`e8a1060`) anchored the mirror on `runRight` and repaired only
  the run. The sheet's *majority* facing is left — the art's backpack reads +0.167 to
  +0.182 across the six pose rows and `runLeft`, against −0.097 on `runRight` — so the
  anchor is the pose rows: row `runLeft`, mirror `flip = !facesLeft`. Seven of the
  eight rows in use come out right, at zero art cost. Ruling (I3), from the ledger:
  **the deferral's premise — "fixing the pose rows needs new art" — was false, and the
  reviewer found the third option I missed.** The verbatim ruling is in the ledger.
- **Spec §8.3 rule 2 now states that it is not applied and cannot be**, with the reason
  and a pointer to `resolveSprite` — the spec is what the later phases read, and it was
  instructing the bug.

---

## Section 1 — Rulings I made

Every line in `progress.md` that begins with `Ruling` — 62 of them, of which 60 begin literally `Ruling:` and 2 open `Ruling (I1):` / `Ruling (I2, plan text):` — grouped by theme, substance verbatim. Line numbers in parentheses are the ruling's line in `/Users/sidharthe/Documents/Source/mimo/.superpowers/sdd/2026-10-16-sprite-pet-overlay/progress.md`. A ruling sits under one heading only.

### Isolation, commits and the ledger

*(progress.md:47)*

Ruling: isolation is a feature branch in the working checkout (`feat/sprite-pet-overlay`), not a `git worktree` — a fresh worktree would not contain the untracked `docs/` that holds this plan and spec, and would need its own `npm install` (node_modules is not shared), while adding nothing: `main` is already untouched by branch work. Cost if wrong: the user's checkout carries branch state, and manual acceptance must happen here rather than in a pristine copy.

*(progress.md:49)*

Ruling: commit `docs/` on the feature branch (commit 3b8be51) — the spec and plan were untracked, so they would not survive into any isolated workspace and could be lost entirely; the brainstorming skill also requires the design doc to be committed. Cost if wrong: one extra docs-only commit on a feature branch, trivially revertable. `music-player-buddy/` stays untracked deliberately (spec §14 — catalog pets must not ship).

*(progress.md:70)*

Ruling: committed the pnpm/loopMs plan amendment as 4a7a07e — the amended plan is the requirements the reviewer and every later task work from, so it travels in git rather than only in the working tree. Cost if wrong: one docs-only commit on the feature branch, revertable.

*(progress.md:78)*

Ruling: plan amendment committed as 159e3a5. Cost if wrong: one docs-only commit on the feature branch.

*(progress.md:206)*

Ruling: **a fix-round review range is based on the fix commit's parent, never on "the head the previous review saw".** I cut this round's package as `8729148..8b95b3d` — the recipe the re-review template names — and it came back with **2 commits and my own plan file inside it**, because `ad08a64` (a controller docs commit, plan text only) had landed *between* the reviewed head and the fix. The template's `FIX_BASE` describes the normal case, where the fix is the very next commit; here the interleaving is the point, because I deliberately commit plan edits as soon as an implementer's commit lands, which is exactly what puts a docs commit between a review and its fix. Re-cut as `ad08a64..8b95b3d` — the fix commit's parent — and the package was one commit and two code files, verified by grepping its `diff --git` lines rather than trusting the script's byte count. This generalises the discipline that has held all run: Task 6's fix range worked as `a20b77e..c894031` only because `a20b77e` happened to be that fix commit's parent too. Cost if wrong: a re-reviewer judges plan prose as if it were the implementer's code, which is how a docs commit gets "fixed" by an implementer who never wrote it.

*(progress.md:268)*

Ruling: **fix round 4 goes to a fresh implementer, not a resumed one.** The Task 8 implementer had corrected me three times and was the most reliable verifier in this task, so its context was the thing I most wanted to keep — but it is no longer addressable in this session, and reconstructing a dispatch is strictly worse than sending one. The cost is that the new implementer inherits my framing with none of the first-hand history, so the dispatch spells out the falsified premise, names the exact target shape, and repeats the standing instruction that a checked fact overriding mine is the wanted behaviour rather than deference. Round 4 also widens beyond the Critical: `slump`'s `frames`, Minor 1's false 3120 threshold, Minor 3 given teeth as a schema requirement, and the two source comments — because all four are consequences of the same corrected premise and splitting them across rounds would leave the plan and the code disagreeing in between.

### Tooling and lockfiles

*(progress.md:59)*

Ruling: R7 — pnpm is the authoritative installer, not npm. Verified: `pnpm-lock.yaml` is tracked (42KB) and `node_modules/.modules.yaml` is present (pnpm layout), while the Task 1 implementer's `npm install -D vitest` additionally left `node_modules/.package-lock.json` and a committed `package-lock.json` — both installers' markers on one tree, guaranteed to drift. Every `npm` command in the plan was rewritten to `pnpm`, and Task 1's commit line now stages `pnpm-lock.yaml`. Cost if wrong: node_modules churn and a lockfile the repo should not carry; both revertable.

*(progress.md:114)*

Ruling: normalized every remaining `npm` run command in the plan to `pnpm` (`npm test` ×11, `npm run tauri dev` ×6, `npm run build` ×1). The Execution Notes already said "Wherever this plan says `npm`, read `pnpm`", so the old text was not wrong, but that sentence is a rule a subagent has to remember; `pnpm` in the command is one it cannot get wrong. The two surviving `npm` mentions are deliberate and stay: the ban on `npm install`, and that same read-as-`pnpm` sentence. Both corrections committed as 0fbe08f; `task-4-brief.md` re-extracted at 93 lines.

### Scope and spec interpretation

*(progress.md:51)*

Ruling: R3 — amended the plan's Global Constraints line on tone (spec §10.1) from "the pet and the panel must call the same aggregate function" to "there is exactly one tone module… the pet consumes `aggregateTone`; `Hud.tsx` keeps its per-gauge `toneFor` calls". The plan's T10 explicitly leaves `Hud.tsx`'s per-axis tones alone, so the old wording contradicted the plan and would have manufactured a false finding in every reviewer's attention lens. The spec's intent is a single source of thresholds, not that the panel display an aggregate it has no UI for. Cost if wrong: the pet's tone and the panel's gauges could disagree on a mixed-axis machine — accepted, because they answer different questions.

*(progress.md:57)*

Ruling: R6 — `loopMs` accepts `0` (schema `min(0)`), overriding the Task 1 implementer's fix. The spec, which is the binding authority, documents `"gaze": {"row": 9, "frames": 16, "loopMs": 0}` at §8.2, where `0` means "not clock-driven — the frame is chosen externally". The implementer kept `min(1)` and moved its fixture to `1000`; that is internally consistent but makes `parsePetManifest` reject the spec's own documented manifest shape, so a user authoring a pet from the spec would get a throw — a direct hit on goal 6. Plan amended toward the spec: schema `min(0)`, Task 3's bundled `pet.json` gaze `loopMs: 0`, and Task 2's generator gained a `loopMs === 0` branch emitting a static frame at index 0 with no `animation` property (plus two tests). Task 1's implementer was right that the plan contradicted itself. Cost if wrong: gaze's phase-6 implementation must set `background-position` directly rather than relying on a CSS animation — which is what an externally-driven frame requires anyway.

*(progress.md:77)*

Ruling: R8 — added an **optional** `rows` to the manifest plus a `superRefine` rejecting any animation whose last frame lands on or past `rows`, computed *via `frameOffset`* so the validator and the renderer cannot disagree about where an animation ends. Optional rather than required: spec §8.2's documented manifest shape must keep parsing, and the bundled `pet.json` (Task 3, `"rows": 11`) is the template a hand-authored pet gets copied from, so the check propagates by example rather than by mandate. Review Focus 1's attribution moved "(Task 1, Task 2)" → "(Task 1, Task 3)", and Task 3 Step 4 gained a test pinning `rows === 11` against the real image — the half a schema cannot see. Cost if wrong: one optional spec-undefined field now travels in the manifest, and two extra tests.

*(progress.md:120)*

Ruling: Task 5's travel test was one-dimensional and I made it two. The brief (and the plan) computed `travelling` as `Math.abs(target.x - previous.x) > TRAVEL_EPSILON` — x only — so a cursor moving straight down, with `|dx|` under 4 grid units (0.4% of the stage width), reported `travelling: false` and posed the pet `idle`. Two things make that a defect rather than a preference: the rig transitions on both axes, so the pet still glides the full vertical distance — a standing glide, which is the exact outcome the run animations exist to prevent; and the plan's own vocabulary contradicts it, since `TRAVEL_EPSILON` is documented as the distance "below which the pet is considered arrived" while a pet 800 units from its target reported that it had arrived. Changed to `Math.hypot(dx, dy)`, added one test pinning a purely vertical move as travel (Task 5 is now 11 tests), and left `facesLeft` x-only with a note explaining why — the art offers only `runLeft`/`runRight`, so a vertical move plays `runRight`, which is closer to walking than a statue sliding sideways. Committed as 40fc190. Cost if wrong: during a straight vertical cursor move the pet plays a rightward run cycle instead of idling, which is a one-line revert and strictly less wrong than the glide.

*(progress.md:134)*

Ruling: **Task 8 paired the sprite mirror with the wrong directional row, and I corrected it in the plan.** Spec §8.3 lists two flip rules that compose: (1) "Facing is `scaleX(-1)` on the sprite container", (2) "When flipped, play the **opposite** directional row (`runRight` ↔ `runLeft`), because a flipped row reads backwards". The plan mapped `facesLeft ? "runLeft" : "runRight"` **and** passed `flip={facesLeft}`, which mirrors `runLeft` — flipping it back — so the pet would have run rightward while travelling leftward. Changed to `facesLeft ? "runRight" : "runLeft"` with a comment stating why the row is the opposite one, so the two mechanisms cancel to the intended direction instead of doubling. Three things made this load-bearing rather than cosmetic: both rows genuinely exist (verified in the committed manifest, rows 1 and 2, 8 frames each), so nothing would have failed loudly — the pet would simply have moonwalked; and **the plan's own Step 6 manual checklist described the broken pairing as the expected result** ("switching to `runRight` while moving right and `runLeft` while moving left, and mirroring when it faces left"), so the human acceptance pass would have confirmed the bug as correct. Step 6 was rewritten to state the observable requirement instead of the row names — "moving left, its legs must run leftward, not rightward", plus a moonwalk symptom to watch for — so the checklist now tests the behavior rather than the implementation. Spec §8.3's third flip rule (mirroring the gaze sector index) is Phase 5 and stays out of scope. Committed with the Task 8 interface fix as f7f24b1. Cost if wrong: the pet faces the wrong way while running whenever it travels left, which is the single most visible thing in this feature and is a one-line revert.

*Superseded: the target expression this ruling chose — `facesLeft ? "runRight" : "runLeft"` paired with `flip={facesLeft}` — **is the net-cancelling pairing itself**, and is the Critical the phase 1–3 audit found. The reasoning about §8.3's rules is sound; the sheet simply does not share the facing those rules assume, so applying both rules cancels. Corrected twice after the audit: `e8a1060` fixed the row to `runRight` with `flip = facesLeft` (which repaired the run and inverted the six pose rows), then `faa6f73` anchored on the sheet's majority facing — row `runLeft`, `flip = !facesLeft` — which fixes seven of the eight rows in use. See the addendum above and the `Ruling (I3)` line in the ledger.*

*(progress.md:156)*

Ruling: **Task 7 does not implement spec §10.2 row 5's stop half, and I corrected the plan.** The row reads "the run errored **or was stopped**", signal `activity === "error"`. Task 7's Step 5 wires `"error"` only into `tools.ts`'s catch around the computer-controlling branch, and `agent.ts`'s instruction is just "set `"thinking"` … and `"idle"` when the run finishes" — so the stop path never sets the field. Verified the shape directly: `store.ts:120-134`'s `stopComputerControl` (the user-facing stop) writes `bubble: "Stopped"` and nothing else, and `agent.ts` returns the literal `"Stopped"` from **five** sites (61, 66, 87, 91, 107) plus the abort branch of its catch (106-108), none of which touch the store. §10.2's own prose forecloses the cheap alternative — "Sniffing the `bubble` string for `"Thinking…"` would work and is **the wrong foundation**" — so the ladder must not read `bubble`, and the field has to be written. Fixed in Task 7's Step 5 by naming the exact shape rather than leaving it to prose: a `failed` flag set in the `catch`, and a `finally` that sets `controller.signal.aborted || failed ? "error" : "idle"` inside the existing `activeAbortController === controller` guard. That one expression covers all seven terminal paths (five in-loop abort returns, the abort-throw, the network throw, and normal completion) with no assignment at any return site, and reusing the existing guard prevents a superseded run's `finally` from clobbering the run that replaced it — line 44 already aborts the previous run on a new request, so that race is real, not hypothetical. Cost if wrong: a stopped run leaves the pet in `thinking` forever (the bug the `finally` exists to prevent) or slumps when it should idle — either way one expression to revert.

*Superseded: the `activeAbortController === controller` guard this ruling relies on was false for the very case it was built for — `stopActiveAgentRun` nulls `activeAbortController`, so a stopped run's `finally` skipped the write and `activity` stayed `"thinking"` (`progress.md:199`, Task 7 Important 1). The ruling at `progress.md:200` replaced it by deleting `activeAbortController = null;`, shipped in Task 7 fix round 1, commit `8b95b3d` (`progress.md:204`).*

*(progress.md:157)*

Ruling: **Task 7's tool-settle reset should restore `"thinking"`, not `"idle"`.** The plan's Step 5 sets `"idle"` after the computer-controlling branch settles. But control then returns to `askAssistant`'s loop, which immediately issues another model request — a round-trip that is seconds long, not a frame — so `"idle"` would pose the pet idle for the whole of it while the assistant is visibly working, and `"acting"` would be equally wrong once the tool has finished. `"thinking"` is the honest resting state between a tool and the next model call, and it is safe because `agent.ts`'s `finally` owns the terminal state, so a tool on the last round still ends at `"idle"`. Cost if wrong: during the seconds between a tool finishing and the next request the pet plays `thinking` instead of `idle`, which is a one-word revert and strictly less wrong than idling mid-run.

*(progress.md:162)*

Ruling: **Task 8's `spent` bookkeeping was broken by the bundled art, and I corrected the plan.** The plan reports every `animationend` as a spent one-shot (`onAnimationEnd={() => setSpent(choice.name)}`) and clears `spent` only when `choice.oneShot` flips to false. But `slump` is the *one* animation the ladder returns from two branches with different `oneShot` flags, and I verified in `src/assets/pets/mimo/pet.json` that it carries `iterations: 2` — finite — so the **hot** branch's slump fires `animationend` and sets `spent: "slump"` while `choice.oneShot` is already false and stays false. The clearing effect's dependency never changes, so it never re-runs and `spent` stays `"slump"`, whereupon the error branch's `spent !== "slump"` guard swallows the next error's slump *entrance* until some other one-shot happens to play and clear it. Fixed by gating the report at its source — `if (choice.oneShot) setSpent(choice.name)` — which also makes the field mean what `state.ts` documents it to mean ("a one-shot that has already played"), since a steady state reporting itself finished was the actual invariant violation. Cost if wrong: a hot spell no longer risks suppressing the next error reaction; the only behaviour given up is `animationend` firing for a state that was never an entrance, which nothing reads.

*(progress.md:169)*

Ruling: **a warn machine's pet still roams, and the implementer's reading of spec §10.2 row 7 is correct.** Its concern 4 flagged a genuine conflict: row 7's animation cell says "`alert` on the rising edge, **else `idle`**", which read literally would mean a merely-warm machine can never play `run`, while the implementation falls through to the travelling rung and returns `run`. I ruled for the implementation on two grounds. §10.3 recasts rows 4, 5 and 7 as *entrances* that "fall through to the steady state below" them, which places row 8 in reach of a fallen-through row 7 — so "else idle" is shorthand for "the drop-through", not a prohibition on roaming. And §10.4 is explicitly labelled the spec author's own call ("my call") and says a **hot** machine "stops roaming **entirely**"; if warn already froze roaming to idle, that decision would be redundant and the word "entirely" would have nothing to contrast with. Cost if wrong: the pet keeps walking on a warm machine instead of standing still, which is one line to invert (hoist the travelling test above the warn branch) and is the less alarming of the two failures.

*(progress.md:200)*

Ruling: **the fix is to delete `activeAbortController = null;` from `stopActiveAgentRun`, not to write `"error"` inside it.** The run's own `finally` already releases the controller, and aborting an already-aborted controller is a no-op, so the line buys nothing while destroying exactly the identity the guard asks about. The reviewer offered both options; I took the one that keeps the terminal-state decision in a single place, since duplicating it in `stopActiveAgentRun` would recreate the per-site assignment problem the `failed` flag exists to remove. Cost if wrong: a stopped run leaves `activeAbortController` pointing at an aborted controller until its `finally` runs, where a later request would abort it again to no effect — no leak of consequence, and the alternative is a duplicated state decision.

*(progress.md:201)*

Ruling: **`runTool`'s `catch` keeps `"error"`, and now says why.** The reviewer was right that it was an inherited default rather than a decision — the catch *returns* an error result instead of throwing, so the loop continues with another model round-trip while `activity` sits at `"error"`, which is in tension with the plan's own reasoning two steps above (a seconds-long round-trip should not show a resting pose). I kept it because a tool that did not execute is the honest reading of §10.2 row 1's "a tool is executing", and because it is self-healing — the next tool or the run's terminal write overwrites it — so it is bounded rather than stuck. Converted to a documented decision with a comment. Cost if wrong: the pet holds the error pose for a few seconds on a tool failure the model is about to retry — visible, cosmetic, one word to change.

*(progress.md:220)*

Ruling: **anchor the rig's bottom-centre on the coordinate — `-translate-x-1/2 -translate-y-full` — and I chose this over the two alternatives the implementer offered, deliberately.** `HOME_POINT.y` fixes the home case alone and leaves the pet clipped whenever the pointer is low, in both `follow` and `point_at`. `-translate-y-1/2` (centre anchor) still clips 36px at home *and* covers the thing being pointed at, which is the opposite of an indicator's job. Feet-anchoring puts the body above the coordinate so the target stays visible beneath it in every mode, and `-translate-x-1/2` centres home instead of leaving it 72px right. The flip is untouched (it lives on `PetSprite`'s own `scaleX(-1)`, not the rig), and Task 10's panel wrapper is positioned against the rig's box so it rides along — I checked that rather than assuming it, including re-deriving `panelOnLeft`'s 600 against a 144px-wide sprite: panel right edge lands at 1188 of 1440, so it still fits and the flip is merely conservative.

*(progress.md:238)*

Ruling: **`forwards` on the finite branch only** — `const fill = animation.iterations === undefined ? "" : " forwards";` appended to the emitted shorthand in `keyframes.ts`, with `pet-anim-idle`'s string deliberately unchanged so the infinite assertion at `keyframes.test.ts:78` still holds and only the greet assertion at `:84` moves. The fix locus is Task 2's reviewed file, taken as a Task 8 review finding: the defect is in the pet's rendering behaviour, and leaving it would mean a milestone whose §10.4 behaviour the documentation actively misdescribes. Plan amended in `54582be` — the `step-end` bullet now carries the fill-mode argument, the snippet emits `fill`, and Step 6 names the slumped pose explicitly.

*Superseded: the round-3 scoped re-review measured `forwards` as behaviourally a no-op — with no explicit 100% keyframe the UA synthesizes `to` from the same cascaded value that `none` reverts to (`progress.md:259-260`, Critical 1) — and the ruling at `progress.md:263` replaced it with a static resting `background-position` on every clocked class rule, shipped in Task 8 fix round 4, commit `524be93` (`progress.md:269`).*

*(progress.md:253)*

Ruling: **`spent` now clears when its one-shot's trigger falls, not when the ladder falls through.** The distinction is the whole bug: the ladder falls through *precisely because of* the suppression, so keying the clear on the fall-through is self-defeating by construction. Rewrote the effect to keep the name only while its trigger is live — `prev === "greet" && talking`, `prev === "slump" && activity === "error"`, `prev === "alert" && tone === "warn"`, else `null` — with deps `[talking, activity, tone]` instead of `[choice.oneShot]`. Returning `prev` unchanged while the trigger still holds is also what keeps the effect from re-running itself: React bails out on an identical value, so there is no render loop. The alert case needed adding for a reason the reviewer did not reach — the rising edge self-suppresses via `previousTone`, so a *second* warn episode after a return to ok would have found `spent` still "alert" and never alerted again. Cost if wrong: a one-shot could replay for the length of its trigger (the bug just fixed) or fail to replay across two separate episodes; either is confined to one effect and one revert.

*(progress.md:255)*

Ruling: **pinned alert-on-startup as intended rather than seeding the ref.** The reviewer called `previousTone: null` reading as a rising edge "an accident of the guard's shape rather than a decision" — fair, since the guard is written as two `!==` comparisons and would behave differently as `=== "ok"`. I ruled the behaviour is right: a machine already warm when the pet first appears has never been acknowledged, so one alert is honest, it happens once because the hot branch above it prevents a double-fire, and the alternative loses the information entirely. Made it a decision rather than an accident by pinning it in a test and documenting it on the field's type — a machine already warm alerts once, because nothing has acknowledged it yet. Cost if wrong: a single one-shot on the pet's first appearance, removable with one guard.

*(progress.md:262)*

Ruling: **Important 2 is a design call, and the manifest is where it belongs — `slump` declares five frames, not eight.** `"slump": { "row": 5, "frames": 5, "loopMs": 1220, "iterations": 2 }` ends the animation on frame 4, the deepest slump, so the hold §10.4 requires is the hold the art actually contains. Chosen over the reviewer's option (b) (`loopMs: 0`, pin a static frame) for a reason it could not have seen: the clockless branch emits `position(pet, animation, 0)` — **frame 0** — so `loopMs: 0` would pin the *upright* pose, not the slump; making it useful would require a new manifest field naming the held frame, i.e. machinery for one pose. Chosen over accepting the artwork (option c) because §10.4's headline mood behaviour would then be visibly wrong. Cost if wrong: the descent plays at 244ms/frame instead of 152ms and the recovery frames 5–7 go unused — both invisible, and both one number in `pet.json` to reverse. **The durable form of the rule is what matters for the user's own art**: a finite animation holds its last frame, so its row must *end* on the pose to be held — cheaper to draw that way than to trim later.

*(progress.md:263)*

Ruling: **the fix is a static resting `background-position` on every animated class rule, not `forwards` and not a synthetic `100%` keyframe.** Each animated `pet-anim-*` rule gains `background-position:` set to that animation's **last** frame. This is the mechanism the clockless branch already uses, and it closes the *class* rather than the instance, twice over: (1) the element now cascades to a real pose when a finite animation ends, and the UA's synthesized `to` agrees with it instead of with cell (0,0); (2) that synthesized `to` is also what an *infinite* loop shows at the instant it crosses `100%`, so unset it was cell (0,0) — a `runRight` pet flashed the `idle` row's first frame once per lap, which the reviewer had filed as a harmless out-of-scope observation and which this same one-line change removes. Rejected the reviewer's `100%`-keyframe variant because it would falsify `keyframes.test.ts:54`'s deliberate assertion and make the UA re-synthesize against a keyframe the generator never intended to own. The assertion I had asked to be *strengthened* in round 3 (`"… step-end infinite"` → anchored on the line ending) is kept: with `forwards` gone there is no leaked token to catch today, but the shorthand is where one would land tomorrow.

*(progress.md:264)*

Ruling: **`idle` becomes required by the schema, so `IDLE_FALLBACK`'s guarantee is real rather than conditional.** `animationAt(pet, IDLE_FALLBACK)` returning `null` would give `PetSprite` a rule-less class and freeze the sprite on one valid-looking cell — silently. The check is one `addIssue` sitting **above** the `rows === undefined` early return, because the two checks are independent: a pet declaring no sheet height is still a pet with no fallback name. Verified it breaks no existing fixture before writing it — every `v2`-derived literal declares `idle`, and `manifest.test.ts:167` already asserts `animationAt(v2, IDLE_FALLBACK)` is non-null, i.e. the test title "and it is always declared" was aspirational until now. This is Minor 3 given teeth instead of a reworded comment, for the reason that matters to this project specifically: **the user will swap in their own art**, and a missing `idle` is the one manifest mistake that fails invisibly.

*(progress.md:309)*

Ruling (I1): **the flip is left in place as dead code, and the check for it is removed from the human checklist rather than repaired.** `panelVisible` is `mode === "docked"`, and docked resolves through `resolveLocomotion` to `HOME_POINT` (x = 500) *without consulting the pointer*, so `500 > 600` is false in every state where the panel is on screen — verified end-to-end by me, not accepted from the reviewer. The reviewer offered the alternative: key the side off the pet's rendered/clamped position, a small change inside this task's own file. I ruled against it, and the reason is this run's own history — the rendered position is not what `target` is, the rig animates over a 500ms transition, and inventing a transition-aware position source in a task that has no way to *see* the result (the implementer and reviewer are both barred from `pnpm tauri dev`) is precisely the "plausible but unverified" shape that produced the inert `forwards` in Task 8 and the unreachable gaze rationale in round 4. Dead-but-specified code whose specification is inert is honest; a live-looking fix nobody can watch is not. So the code faithfully implements a spec §11 phase 3 requirement that phase 3 cannot exercise, the plan and brief now say exactly that, and the phase-5 input problem (key the side off the *rendered* position, not the destination) is on the carry-forward where the phase that makes it live can act on it. The ~100ms `⌃⌥D`-from-the-right case stays on the human checklist, since it is real, reachable, and self-correcting.

### Plan text versus shipped code

*(progress.md:102)*

Ruling: two review notes corrected in the plan text rather than in code, because both are documentation/behavior mismatches with no spec violation. (a) `--pet-scale` declared on `.pet-sprite` cannot be overridden from an ancestor — an element's own declaration beats an inherited one — so the plan's claim that a caller may set `--pet-scale: 1` on the rig was false; corrected, with `--pet-slowdown` noted as the opposite case because it is only read with a fallback. (b) Exactly one `pet-anim-*` class may be applied at a time, since a clocked class's `animation` shorthand owns `background-position`; documented as a stated invariant. Verified Task 8's `PetSprite` already composes `pet-sprite` + one animation class, so nothing needed changing. Cost if wrong: none — both are now recorded constraints for later tasks.

*(progress.md:113)*

Ruling: Task 4's brief carried two false statements, corrected in the plan rather than left for a reviewer to trip over. (a) "This extracts the aggregate that `Hud.tsx` currently computes inline" — false; `Hud.tsx:34,41,49` computes three per-gauge `toneFor` calls and no aggregate. (b) "It reads the shared function in Task 10, when it is reparented" — false; Task 10 only drops the panel's drag affordance and reparents it into the pet's rig, and its text says nothing about routing tones through `aggregateTone`. Both contradicted ruling R3, whose whole point was that the old tone wording "would have manufactured a false finding in every reviewer's attention lens" — this is that same defect, still live in the brief a reviewer reads. Rewritten to: the panel keeps its per-gauge calls because cpu and memory are percentages while temperature is celsius, so the panel and the pet answer different questions; what is shared is the thresholds and the `Tone` type, not the aggregate. Cost if wrong: none — `aggregateTone` is additive, `Hud.tsx` is untouched by Task 4 either way, and the corrected text only stops a reviewer from filing a finding that Task 10 was supposed to make a call site.

*(progress.md:121)*

Ruling: added `GRID_MAX = 1000` to Task 5's Interfaces "Produces" list. The implementation the plan itself specifies exports it, but the list omitted it, so every reviewer's attention lens would have seen an unlisted export and filed it under "Extra". Same class of defect as R3, same fix: correct the text rather than the code. Committed as the follow-up commit. Cost if wrong: none — one more documented export.

*(progress.md:135)*

Ruling: added `usePrefersReducedMotion` to Task 8's Interfaces "Produces" list, the same text-versus-code correction as `GRID_MAX`. The plan's own Task 8 code exports it while the interface list omitted it, so a reviewer holding the list would have seen an unlisted export and filed it under "Extra". Also recorded in the same commit that the file is `useReducedMotion.ts` while the hook is `usePrefersReducedMotion` — a file/export name mismatch a reviewer could otherwise flag as an inconsistency. Cost if wrong: none.

*(progress.md:140)*

Ruling: Task 4 needs no code change, and I corrected the plan's **Review Focus 2 rationale** instead, because an inaccurate rationale is what manufactures false findings in later reviewers' attention lenses (the same defect class as R3 and the Task 4 brief). The old line claimed a null-sensor machine would "read as permanently calm and the pet never reacts" — false twice over: a null temperature is indistinguishable from 0 at this interface, and such a machine still reaches warn and hot through cpu and memory. The line now states what is true — a null sensor is not a reading of zero, the skip is verified by construction, and the discriminating test cannot exist — with the reason, so the next reviewer to read it does not file this as a coverage gap. Committed with the Task 8/Task 10 corrections as 12e07d6. Cost if wrong: a future reader might not add a test for a null temperature that could never observe the difference anyway; the behavior is still correct.

*(progress.md:143)*

Ruling: de-duplicated Task 8's test, which appeared **twice** in the plan — once as a code block in its "Testing note" and again in Step 1 — with the note's copy naming an undefined `v1Pet` while Step 1's names `v1`. Verbatim duplication of a logic block is precisely what the review rubric files as Important, so a reviewer would have been correct to flag the plan's own text as a defect. Kept Step 1's copy (it exercises the `parsePetManifest` boundary, the note's does not) and reduced the note to its reasoning plus a forward pointer to Task 10. Also relabelled Step 1: it was titled "Write the failing test" while the same step admits the case passes immediately, and the dispatch contract asks implementers to report RED evidence — a step that cannot go red invites a fabricated or misreported RED. It now says plainly that it is a characterisation test with no RED to observe, which Task 8's dispatch must repeat so the implementer does not chase one. Corrected "the rig's arithmetic by Task 5" to what Task 5 actually covers (travel and facing), and "a 9-row pet literal" to a v1 literal that declares no `rows` — which is the accurate reading and reinforces R8.

*(progress.md:163)*

Ruling: corrected Task 8's own justification in the same commit, because it was false and would have licensed the bug. The `PetSprite` prop comment read "Only finite animations fire this; an `infinite` loop never does, so the idle and looping states cannot accidentally report themselves as finished" — finiteness is not the discriminator, since the hot slump is both finite and a steady state (§10.4). The comment now says the caller decides which names count, so the code's stated reason matches its behaviour rather than contradicting it. Cost if wrong: none — the comment is the whole defect.

*(progress.md:164)*

Ruling: two Task 8 text corrections of the same class as `GRID_MAX` and `usePrefersReducedMotion`, where the plan's code and the plan's interface list disagree. (a) Step 7's `git add` omitted `src/features/pet/useReducedMotion.ts` even though Step 4 creates it and the Files list mandates it, so the task would have committed five of its six files and left the sixth untracked. (b) The `PetSprite` "Produces" line omitted the `onAnimationEnd` prop that Step 3's own code defines and Step 5's caller passes, so a reviewer holding the interface list would have filed a mandated prop as "Extra". Both fixed in the text, not the code. Cost if wrong: none.

*(progress.md:202)*

Ruling: **the miscount in the shipped comment is my error, and the fix is in the plan as well as the comment.** `agent.ts:119` says "all five in-loop `"Stopped"` returns"; there are **four** (`:66`, `:71`, `:92`, `:96`) plus the catch's fifth (`:113`). The implementer wrote that comment by transcribing my prose, which said "five sites inside the loop (lines 61, 66, 87, 91, 107)" — and those line numbers were *also* stale, because this task's own edits shift every line below them. So the plan prose is the root cause of both the wrong count and the wrong lines, and I corrected it to describe the exits without line numbers, with a note saying why. A line reference in a plan that the plan's own task edits is a reference guaranteed to go stale. Cost if wrong: none — the expression always covered every path, which is why the bug it hid was in the *guard*, not the condition.

*(progress.md:258)*

Ruling: **Task 7's Step 5 placement instruction was ambiguous in a way that would have shipped the wrong behaviour, and I rewrote it as the full shape.** My earlier amendment said to set `"thinking"` "after the branch settles without error", which reads naturally as "after the `if (tool.controlsComputer)` block" — and that block sits *before* the existing `return await tool.run(args)` at `tools.ts:427`, so the pet's `working` state would have been overwritten before any tool ran and spec §10.2 row 1 would never have been visible at all. Verified the real shape by reading the function: the writers have to wrap a restructured `const outcome = await tool.run(args)`. Also found the denial path while reading it — `if (!approved) return { result: "the user denied this action" }` at `:423` returns without running anything, so with only the three prose writers it would strand the pet in `working` until some later tool ran, because the run's terminal state lives in `agent.ts` and fires only at the end of the whole run. Both fixed by giving the complete block plus the three details that are easy to get wrong: `"acting"` at the top of the `try` and not inside the branch (row 1's condition is "a tool is executing", which includes read-only tools), `tool.run` awaited into a named `outcome`, and the denial path restoring `"thinking"` explicitly. Cost if wrong: the pet shows the wrong pose during tool execution and after a denied confirmation — both visible, both one line.

*(progress.md:310)*

Ruling (I2, plan text): **Step 3's resizability basis was refuted by the reviewer and is corrected**, not merely softened — `tauri.conf.json` marks the assistant window `"resizable": false` and nothing calls `set_resizable`, so the parked overrun (`W < 810`) is unreachable rather than live, and the earlier "so a user who shrinks it far enough reintroduces an overrun" sentence was false as written. Same class as the `startDragging` tense error: a claim about the tree that was never true or never stayed true.

### Art and licensing

*(progress.md:92)*

Ruling: Task 3 fetches the art **by commit SHA** (`4b1e0715938fe373fb2df528ef07aed9e27a4c79`) instead of by `main` — a binary is being committed into this repo, so the revision those bytes came from belongs in the repo, and `main` would silently re-point a later rebuild at different art. Committed as c277e65. Cost if wrong: the pinned revision goes stale and a future re-fetch needs a deliberate bump, which is the intent.

*(progress.md:124)*

Ruling: the MIT notice is **not** carried into a packaged build, and I am recording that as a handover obligation rather than adding a bundling step. The reviewer's grep found no mechanism — `LICENSE-openpets.txt` is never imported, and Vite emits only referenced assets, so nothing copies it into the bundle. Three reasons to document rather than fix: the art is explicitly a prototype the user intends to replace with their own, so a mechanism would be built for a temporary asset; the notice obligation attaches to whoever distributes, and this overlay is not distributed; and the file does ship in the repo, so a source distribution is covered. It goes in the handover checklist as a named gap. Cost if wrong: a future packaged build ships MIT art without its notice — now a visible, written gap rather than a silent one.

### Evidence and verification

*(progress.md:53)*

Ruling: R4 — implementers must NOT run `npm run tauri dev`, and reviewers must not require it. A dev run compiles Rust, opens a GUI window and blocks; no subagent can verify a pet's visual idling, and none should try. Automated evidence per task is `npm test` plus `npx tsc --noEmit` (T11 adds `cargo check`). Every visual/interactive check the plan specifies is accumulated into ONE manual acceptance checklist for the human partner at the end, verbatim from the plan's verification steps. Cost if wrong: visual regressions (a blank sprite, a frozen one-shot, the wrong flip row) escape automated review and surface only at manual acceptance — real, and the reason the checklist is exhaustive rather than summarized.

*(progress.md:55)*

Ruling: R5 — in T1's test, build the malformed manifest by copying and deleting rather than destructuring (`const bad = { ...v2 } as Record<string, unknown>; delete bad.columns;`), because the destructured `columns` binding is unused and would fail the project's TS settings. Cost if wrong: none — identical object under test, one fewer binding.

*(progress.md:101)*

Ruling: fix the assertion rather than accept it — anchored on newline+indent (`"@keyframes pet-anim-idle {\n  0% { background-position: "` and `"\n  83.3333% { background-position: "`) so neither can match a `50%`/`150%`-style substring. This deliberately overrides the plan's verbatim test text, which the implementer had been told to reproduce unchanged; the brief was rewritten and the implementer told explicitly that the deviation is the controller's call. Also folded in: the clockless assertion now pins the row axis too (it could previously pass if the static branch ignored the animation's row), and the local `frameWidth` (which actually held the *sheet* width, 1536) renamed to `sheetWidth`. Committed as 61b9223. Cost if wrong: slightly more verbose assertions that are harder to satisfy by accident, which is the point.

*(progress.md:144)*

Ruling: Task 10's Test field now states *why* it adds none rather than leaving the gap to be discovered: `vitest.config.ts` is `environment: "node"` with `include: ["src/**/*.test.ts"]` and the repo has no component-testing stack (`package.json` carries only `vitest`), so a React conditional cannot be exercised without adding `jsdom` plus Testing Library for two comparisons — and Task 8's testing note already made that call for the same reason. Verified both facts by reading the config and the dependency list. Cost if wrong: `panelVisible` and `panelOnLeft` remain hand-verified.

*(progress.md:181)*

Ruling: **Task 7's automated evidence is `pnpm test` plus `pnpm exec tsc --noEmit`, and Step 6's `pnpm tauri dev` is a human check, not an implementer step.** The plan's own Execution Notes say the `pnpm tauri dev` steps specify what a human verifies, and this task's stated expectation is that it changes no visible behaviour — so the implementer has nothing to see. Its dispatch tells it to skip Step 6 and that the check joins the single accumulated acceptance checklist instead. Cost if wrong: one GUI check verified by the human at the end rather than mid-task, on a change whose entire visible effect is deferred to Task 8.

*(progress.md:192)*

Ruling: **spec §10.2's pose table gets its human check in Task 8's Step 6, because Task 8 is the first and only task where it is observable.** Task 7's own Step 6 correctly says the task "changes no visible behavior" — nothing renders yet — and no later task revisits the poses, so the plan's most user-visible behaviour would have gone to the human's acceptance checklist unverified, with four of its rows (`thinking`, `working`, `waiting`, `error`) never checked by anyone. Added the four reachable poses to Task 8's Step 6 with the cue that triggers each, plus the two mood poses flagged as needing an actually-warm machine rather than a keypress. The `error`-via-stop check is the one that matters most: it is §10.2 row 5's second half, it is the only signal the stop path has (since `stopComputerControl` writes only a bubble), and it is the whole reason Task 7's `failed`-flag `finally` exists. Cost if wrong: four GUI checks on the human's list that would otherwise have been missing entirely.

*(progress.md:193)*

Ruling: **Task 11's Step 4 checks all seven global shortcuts, not the four it named.** Read the registrations at `src-tauri/src/lib.rs:21-30` rather than trusting the step's remembered list: `Alt+Space`, `⌃⌥P`, `⌃⌥F`, `⌃⌥D`, `⌃⌥T` (talk test), `⌃⌥H`, `⌃⌥S` (stop actions), plus `⌃⇧Q` to quit. `⌃⌥T` was missing while Task 8's own Step 6 asks the human to press it, and `⌃⌥S` was missing while being the hotkey that drives the stop path Task 7 just wired — the one shortcut whose regression this task could plausibly cause and whose absence would leave the pet stranded in `working` with no way to notice. Cost if wrong: two extra keystrokes in a manual check.

*(progress.md:207)*

Ruling: **the re-review is told to settle the deletion's blast radius rather than assume it, and I checked it first so the check could be aimed.** Removing the null leaves `activeAbortController` pointing at an aborted controller after a stop, until the run's `finally` releases it, so the real question is whether anything relied on the field being null. Checked: the field is module-private to `agent.ts` (readers are only the `finally` guard, the `?.abort()` at the top of `askAssistant`, and the assignment after it), and the sole external consumer of `stopActiveAgentRun` is `useAssistant.ts:85`, which calls it and asks nothing of the controller afterwards. So nothing can depend on it. Handed to the re-reviewer as a named risk with what I found, since both are cheap and a refutation would be a real finding. Cost if wrong: an aborted controller lingers in a module-local until the run unwinds — no leak of consequence, but worth being sure.

*(progress.md:240)*

Ruling: **follow latency is a human calibration call, deferred to Task 9's Step 2, not guessed.** The review measured that `PointerCursor` uses `duration-100` while following and `duration-500` otherwise, while the rig carries a flat `duration-500`, so with a ~60ms poll restarting a 500ms ease-out the pet visibly trails by roughly 170ms of pointer travel — worst in the one mode whose manual check is "tracks the mouse". Whether that reads as a float or as broken is an eye judgement no test can make; Task 9's step now asks for it explicitly and notes the file's deletion in that same step is the deadline, since the calibration otherwise disappears with `PointerCursor`.

*Superseded: the "deadline" in this ruling (Task 9's Step 2, which deleted the comparison file) was never enforceable, and nothing was lost at it because the reference values were quoted into the carry-forward before the deletion — the item stays open as a manual checklist entry; see the ruling at `progress.md:297` and `final-review-carry-forward.md:57-69`.*

*(progress.md:247)*

Ruling: **the implementer corrected the previous reviewer, correctly, and I verified the ordering myself before accepting it.** The reviewer's Important #2 claimed "no replay is possible" — that clearing `spent` on the fall-through leaves `name` unchanged, so the className is identical and a finished animation cannot restart. True on the *hot* rung, where the ladder returns `slump` with or without `spent`. False in general: on a *different* fall-through name the class changes **twice** — greet → idle → back to greet — and re-adding `animation-name: pet-anim-greet` after removing it does start a fresh animation, so greet would replay ~twice across `talking`'s 3000ms. The implementer refused a blanket version of my instruction and wrote a per-rung statement instead; the comment now distinguishes same-name (nothing replays) from different-name (it replays). The design conclusion was always right and the code always implemented it; what was wrong was a *mechanism* claim, now accurate at the rung level. **Third correction from this one implementer in three rounds, and the second time it corrected something I had asserted** — it is functioning as a more reliable verifier than my own instructions, which is worth naming: my instructions have been the least reliable input to this task.

*(progress.md:254)*

Ruling: **Task 6 gets a fix round for its missing assertions**, and I corrected one of the reviewer's findings before acting on it. Its Important 1 stands and is the sharpest: dropping the error branch's `spent !== "slump"` guard, or unifying the two `slump` branches to one `oneShot` value, passes all 18 tests — and those two bits are exactly the cross-task contract Task 8's gate reads, so the contract was unpinned on both sides. Its Important 2 needed one correction: it listed rungs 1↔2 as swappable without failure, but both rungs read `activity`, a single enum, so they are mutually exclusive by construction and the swap is unobservable — the same argument it correctly applied to rungs 6↔7. So rungs 2↔3 were already pinned, 1↔2 and 6↔7 need nothing, and the four pairs that genuinely needed cases are 3↔4, 4↔5, 5↔6 and 7↔8. Added nine cases to Task 6's plan block (six on the ladder, three on `oneShot`/`suppress`), every one hand-evaluated against the implementation before I wrote it, taking the task from 18 tests to 27. Cost if wrong: a few redundant assertions on a pure function, against a cross-task contract that would otherwise break silently.

*(progress.md:277)*

Ruling: **Minor 3 is a pace judgement, so it goes on the human's checklist rather than being decided here.** Trimming `frames` 8 → 5 while leaving `loopMs` at 1220ms silently moved the slump from 152.5ms/frame to 244ms/frame. I had considered this while making the ruling and chose minimal change — but "I considered it" is not the same as "it is recorded where a human will see it", and the reviewer is right that a changed cadence should not pass unremarked. Step 6 now names it and gives both numbers: keeping 1220 lengthens the gesture, 762 restores the artist's per-frame timing. Same treatment as Task 9's follow latency — the run has no basis for guessing at a visual pace, and pretending otherwise would put a fabricated preference into the art.

*(progress.md:286)*

Ruling: **the WebKit gap is the most important thing in the report, and it is now recorded in three places.** Every measurement behind this mechanism — the inert `forwards`, the resting frame, the pose at the end, the loop boundary — was taken in headless Blink, while Tauri 2 renders in the platform webview, i.e. **WKWebView on macOS, the only platform this run has developed or verified on**. The reviewer volunteered the limit; it is larger than a caveat because it means the manual checklist's pose items are the *first* execution of the mechanism on the engine that ships, and a WebKit divergence would present exactly as the bug round 4 fixed. Recorded in the carry-forward, in Task 8's Step 6 as a diagnostic ("look here before suspecting Task 2 regressed"), and here. A WebKit run is cheap — `pnpm tauri dev` is already on the checklist — so this is a checklist emphasis change, not a new task.

*(progress.md:297)*

Ruling: **the follow-latency item is not an implementer failure, and my own framing of it was wrong.** The reviewer filed it Important — the calibration Task 9's brief asked for has no recorded outcome and the comparison file is gone. The first half is true; the second is not, because I quoted `PointerCursor`'s exact speed-class line into the carry-forward *before* deletion, so the reference survives. What was actually wrong is that I wrote a *human eye judgement* into an implementer's step and called that step its deadline. No agent in this run can make that call — the implementer and the reviewer are both barred from `pnpm tauri dev` by the execution notes, and I am the controller, not a second pair of eyes on a GUI. So the item stays open as a manual-checklist entry that can be done at any later human pass, and the "deadline" framing has been removed from the carry-forward because it was mine and it overstated the loss. Second time in this run that I have discovered my own instruction was the least reliable part of a step; the rule now: **a check no agent in the run can perform belongs on the human's checklist, not in an implementer's brief.**

### Parked defects and accepted costs

*(progress.md:125)*

Ruling: parked Task 3's one Minor (the comment at `manifest.test.ts:158-159` — "this pins it against the real image, which the schema cannot see" — overstates what the test does, since it compares against the literals `11`/`8` and never reads the image). Parked rather than fixed, and specifically **not** fixed the reviewer's other suggested way: it offered "add a cheap header-level dimension assertion so image/manifest mismatch is caught by CI", which would make the test read the sheet and *infer* geometry — the one thing spec §8.2 forbids ("Geometry is declared by the manifest, never inferred"). So the comment is the whole defect and a reword is the whole fix. It rides along with Task 8, which already extends this same file (Review Focus 5's v1/no-gaze case), rather than costing a fix round for a comment. Cost if wrong: a prose comment stays slightly stronger than its assertion until Task 8.

*Superseded: only its line reference, not the ruling — progress.md:196 corrects the ledger's `manifest.test.ts:158-159` to lines 101-102 and records that the ruling stands; the reword rode along with Task 8 (`d4ee727`), where the comment was corrected (`progress.md:221`) and confirmed accurate (`progress.md:242`).*

*(progress.md:141)*

Ruling: Task 4's three Minors parked, no action. (a) `memoryTotal > 0` is a real branch with no test — but `Hud.tsx` carries the identical untested guard, so adding one here would test the new copy and leave the old one open; a real fix is a shared helper, which is a refactor this plan does not call for. (b) No boundary tests at exactly 70/90/80/92, and a swapped-constant wiring would slip through — but the wiring is a three-line block whose correctness was verified by reading, and `toneFor`'s boundaries are pre-existing and shared. (c) The test name "reads ok when nothing is loaded" describes a low-load machine rather than an empty one; cosmetic and the fixture is mandated verbatim. Cost if wrong: the aggregate's threshold wiring stays covered by reading rather than by assertion.

*(progress.md:153)*

Ruling: Task 5's `clampAxis(+Infinity) → 0` quirk is parked, and the reviewer materially downgraded it. Its out-of-diff check against the installed zod established that zod 4.6 rejects **both** `NaN` and `Infinity` (`NaN: false, Inf: false, 1e9: true`), so `gridPointSchema` (`src/lib/schemas.ts:11-14`, a bare `z.object({x: z.number(), y: z.number()})`) can never yield a non-finite point from Rust at all — the guard is defence against client-side arithmetic, which is Phase 5's wander, not anything this plan ships. Review Focus 4's requirement ("cannot be flung off-screen", no `NaN` to CSS) holds either way because `0` is on-stage and finite, and the existing test asserts `(0,500)` for NaN, so the behaviour is specified rather than accidental. No change; recorded as a known quirk for the final review. Cost if wrong: a `+Infinity` reaches a stage corner instead of the far edge — both on-screen, and unreachable in phases 1-3.

*(progress.md:154)*

Ruling: Task 5's three remaining Minors parked, no action. (a) `home?: GridPoint` has no caller in the plan (Task 8 passes `mode`/`pointer`/`liveCursor`/`previous`) and no test — it is plan-mandated surface, not the implementer's invention, so it is a plan-text question rather than a code defect; it is an optional parameter with a correct default, and Phase 5's wander is its plausible first caller, so dropping it now would cost a signature change later. (b) No test exercises the clamp *through* `resolveLocomotion` — tests 9-11 call `clampPoint` directly, so an implementation returning `raw` unclamped at `locomotion.ts:38` would pass all 11; the wiring is visibly correct at that line and the mandated test text is the brief's, so this is a brief gap, not an implementer error. One added case (`liveCursor: at(5000, -20)` expecting `{x:1000, y:0}`) closes it whenever the file is next touched. (c) No assertion that `facesLeft` is `false` when `previous` is `null`, and no boundary case at exactly distance 4; both one-line additions. Cost if wrong: the clamp's real-path wiring rests on reading rather than assertion, and a first-frame flip would render unmirrored — neither is reachable wrong today.

*(progress.md:185)*

Ruling: **the three non-adjacent rung orderings the re-reviewer found unpinned stay unpinned, deliberately.** It named waiting vs hot (nothing sets `hasPending && tone === "hot"`), waiting vs travelling (nothing sets `hasPending && travelling`), and error vs the warn edge (nothing sets `activity === "error"` on a warn rising edge), and correctly noted the finding was scoped to adjacent pairs so none of them blocks. I did not dispatch a fourth round for them because a characterisation test cannot help here: the code already returns `waiting` over the hot slump, `waiting` over travelling, and `error` over the warn edge, and every one of those is the right call — a pending confirmation is a blocking user-facing event and outranks a mood; the same argument outranks travel; and an error is the stronger signal on any tie. Adding tests would only freeze behaviour I have just judged correct, and the value that was actually missing is the judgment, which is now recorded. Cost if wrong: a rare co-occurrence (a machine hot *and* holding a confirmation) poses `waiting` where `slump` might be preferred — visible, cosmetic, one rung's move to change.

*(progress.md:186)*

Ruling: **`state.test.ts:144-147` stays, though its kill claim is the weakest of the nine.** The re-reviewer showed it repeats the input of :127-130 and the assertion of :141, uniquely killing only a contrived spent-dependent `oneShot` that diverges between the two hot calls. That is not tautological — it does die under a mutation — and on a pure function the cost of one redundant assertion is nil, so removing it would spend a review cycle to make the suite marginally smaller. Cost if wrong: one redundant assertion.

*(progress.md:210)*

Ruling: **`useAssistantStore.reset()` not clearing `activity` is moot, so it gets no fix and no test.** The re-reviewer flagged it as pre-existing and out of scope; checking found `reset` is declared (`store.ts:49`) and implemented (`:142`) but **called from no app code at all** — the only matches are inside `store.ts` and possibly tests. A field it fails to clear cannot matter through a path nothing invokes, and Task 7's own report already noted it deliberately. Carried to the final review as an observation about dead surface, not as a defect in this task. Cost if wrong: nothing today; if `reset` ever gains a caller, `activity` would survive it and the pet would keep its last pose.

*(progress.md:211)*

Ruling: **no test was added for the writers, and the gap is now a named item for the final review rather than a Task 7 to-do.** Three rounds agreed on this independently — the implementer flagged it, the reviewer accepted it, the re-reviewer confirmed no test file appears in the fix diff — and the reason holds up: `vitest.config.ts` is `environment: "node"` with `include: ["src/**/*.test.ts"]`, `package.json` carries only `vitest ^5.0.5`, and reaching `runTool` means stubbing `../../lib/tauri` and the approval promise. What is worth recording is the shape of the miss: Important 1 was a writer-that-never-fires bug, the exact class a test with a stubbed `stopActiveAgentRun` would have caught, and it was found by reading instead. Cost if wrong: the three writers stay covered by typecheck and reading only, and a future change to the abort plumbing can silently break the stop pose again.

## Section 2 — Manual acceptance checklist

Every item below needs a human at the keyboard running `pnpm tauri dev`; the plan's Execution Notes (`plan:35`) say no implementer runs the app, and ruling R4 (`progress:53`) routes every visual/interactive check into this one accumulated list. Reference values are copied exactly as the sources quote them — a check without its reference value cannot be judged. Sources are abbreviated as:

- **plan** = `/Users/sidharthe/Documents/Source/mimo/docs/superpowers/plans/2026-10-16-sprite-pet-overlay.md`
- **progress** = `/Users/sidharthe/Documents/Source/mimo/.superpowers/sdd/2026-10-16-sprite-pet-overlay/progress.md`
- **carry-forward** = `/Users/sidharthe/Documents/Source/mimo/.superpowers/sdd/2026-10-16-sprite-pet-overlay/final-review-carry-forward.md`

### Task 7 — `activity` writers (source: plan Task 7 Step 6, plan:1406-1409)

1. **Launch the app and confirm nothing regressed.** Run `pnpm tauri dev`, press `Alt+Space`, and ask something that triggers a computer-controlling tool. Expected: no crash, and the app behaves exactly as before — this task changes no visible behaviour; the `activity` value is consumed in Task 8. Source: plan Task 7 Step 6 (plan:1408-1409). Reference values: none. **Verification** (binary pass/fail). *Note: ruling at `progress:181` moved this step out of the implementer's brief and onto the human's list; ruling at `progress:192` moved the pose-table check that this task's writers feed into Task 8's Step 6, because nothing renders before Task 8.*

### Task 8 — the pet renders and idles (source: plan Task 8 Step 6, `Run: pnpm tauri dev` at plan:1728)

1. **Confirm the pet is wholly inside the window and breathing.** Expect a pet sitting at `HOME_POINT` (bottom-centre), **wholly inside the window — the entire pet, feet to head, not just its head above the bottom edge** — cycling through its idle row, visibly breathing/looping, not a frozen frame. Reference values: without the rig's `-translate-x-1/2 -translate-y-full` the pet is **73% below the window bottom at rest** (its box is 144 × 156 CSS px), which is easy to mistake for "the pet is small" rather than "the pet is cut off". Source: plan Task 8 Step 6 (plan:1729); `progress:219`. **Verification.**

2. **Confirm the pet faces the way it travels.** Press `⌃⌥F` (follow) and confirm the pet tracks the mouse and **faces the way it is going** — moving left, its legs must run leftward, not rightward, and its body must lead with the left side. If it appears to moonwalk — gliding left while its legs run right — the mirror and the direction row are inverted. Confirm it also mirrors while idling and greeting, so every pose faces the travel direction. Reference values: **none quoted — and the ones that used to be here (`facesLeft ? "runRight" : "runLeft"` with `flip={facesLeft}`, `progress:134`) were the shipped bug.** As built, `resolveSprite` fixes the row to `runLeft` for `"run"` and every other animation keeps its own row, with `flip = !facesLeft` — the mirror alone carries the direction, inverted, because this sheet is drawn largely facing left. Source: plan Task 8 Step 6 (plan:1729). **Verification.**

3. **Drive the pointer to all four edges.** While following, take the pointer to each of the four screen edges and confirm the pet stays **wholly** visible at every one. Reference values: the **top edge** is the case the feet anchor creates, "since a pet anchored by its feet at `top: 0` is entirely above the window"; the **bottom edge** is the case a raised `HOME_POINT.y` would have left broken; if the pet vanishes or is cut off at any edge, the `clamp()` on `--x`/`--y` is missing or its min/max are wrong ("the pet spends real time at the top edge during ordinary mousing"). Source: plan Task 8 Step 6 (plan:1729); `progress:227-231`. **Verification.**

4. **Judge whether the pet still reads as pointing while in a clamp band.** Park the pointer on the menu bar and ask a **second, different** question: not "is the pet visible" — it is — but **"does it still read as pointing at the menu bar?"** Reference values: in the top **156px** band the pet's feet sit at a fixed 156px and the target ends up *above* its head, the reverse of the usual arrangement; the same happens in the outer **72px** on each side; `travelling` is still computed from the unclamped grid target, so while pinned there the pet runs on the spot; the clamp decouples the pet from the coordinate in two bands — **y ≤ 187.5 grid at 144×156, and the outer 72px each side** (`carry-forward:48-51`). Source: plan Task 8 Step 6 (plan:1731); `carry-forward:48-51`. **Judgement** — this is "the one thing the manual checklist asks the human to *judge* rather than verify" (`carry-forward:48-51`). If it reads as broken rather than as "pressed against the edge", that is a design finding for the final review, not a bug in this task.

5. **Run the talk test.** Press `⌃⌥T` and watch a full cycle: `greet` plays twice through and then the pet **settles back into idle** and keeps looping; it must **not freeze on the last greet frame** — that is the `suppress` wiring, "the single most likely thing to be wrong here". Reference values: greet's **1400ms** entrance must finish inside `talking`'s **3000ms** or §10.3's fall-through stops being visible (`carry-forward:45-47`); greet runs **2 × 700ms** (`progress:252`). Source: plan Task 8 Step 6 (plan:1733). **Verification.**

6. **Watch for mirror strobing while following leftward with a tool running.** The mirror is driven by `facesLeft`, which `resolveLocomotion` derives from the **previous target**, not from the previous rendered position — `Pet.tsx` updates that ref in an effect *after* render. So a converging, jittering follow sample can flip the mirror on successive renders while a pose row (working, thinking) is held, and because the mirror now drives *every* row rather than only the run, a flicker would show on all of them. Nothing automated can see this. Source: `carry-forward`'s `facesLeft` item. **Verification.**

7. **Check the §10.2 pose table.** This is the first and only task where the table is observable. Source: plan Task 8 Step 6 (plan:1735-1740); ruling at `progress:192`.
   - **`thinking`** (row 8): press `Alt+Space` and ask anything — while the request is in flight the pet shows the thinking pose, not idle.
   - **`working`** (row 7): ask something that makes the assistant use a computer-controlling tool (e.g. "look at my screen") — the pet switches to the working pose **while the tool executes** and returns to thinking afterwards. If it skips straight to thinking, the `outcome` restructuring in Task 7 was not done and the pet never shows `working` at all.
   - **`waiting`** (row 6): trigger an important action so the confirmation dialog appears — the pet waits rather than idling.
   - **`error`** (row 5) **via the stop path**: while a computer-controlling action is running, press `⌃⌥S` — the pet must show the error pose rather than sitting in `working`. This is §10.2 row 5's second half ("the run errored **or was stopped**"), and the stop path has no other signal, since `stopComputerControl` writes only a bubble.
   **Verification.**

7. **Check the two mood poses (only if the machine actually is hot).** They "need an actually-warm machine rather than a keypress", so check them only if this one is hot.
   - `slump` (row 5, the hot steady state): it should play its **two iterations** and then **hold its deepest slumped pose** — head bowed, body low — for as long as the machine stays hot. Source: plan Task 8 Step 6 (plan:1742-1747). Two independent causes of the same visible failure are named, so check both: (a) **the class rule rests nowhere** — an `animation` shorthand resets `animation-fill-mode` to `none`, and with no `background-position` on `slump`'s class rule a finished animation reverts to the initial `0% 0%` = cell (row 0, column 0), the `idle` row's first frame, so the pet **stands up** and freezes; adding `animation-fill-mode: forwards` does **not** repair this on its own; (b) **the row does not end on the slump** — row 5 is a slump-*and-recover* arc, so if `slump` declared all **eight** frames the hold would be frame 7 (upright again). **Verification.**
   - `alert`: a hot machine should `alert` **once** on first sight and then not re-alert while it stays hot. Source: plan Task 8 Step 6 (plan:1742). **Verification.**
   - `alert` hold: the row is finite (`frames: 5, iterations: 2`), so it too rests on its last frame, **(4,4)**, which has never been looked at; the hold is visible for at most one frame because the alert rung needs the rising edge *and* `spent !== "alert"`, so `animationend` sets `spent`, the ladder falls through to a different name and the class changes. Source: `carry-forward:92-99`; `progress:272`. **Verification** — the one frame shown should be the alert row's settled pose rather than the cell-(0,0) flash it replaced. If the original art wants a specific alert hold, the same "the row must end on the held pose" rule applies.

8. **Judge the slump's pace.** This is "the one thing here no reasoning can settle". Reference values: `frames` was trimmed **8 → 5** with `loopMs` deliberately left at **1220ms**, so the descent now runs at **244ms/frame** where the artist drew **152.5ms/frame**; the hold arrives at the same instant either way (**2 × 1220ms**, exactly as the untrimmed eight-frame version did), so only the pace *inside* the gesture changed; scaling `loopMs` to **762** (**not 762.5** — `loopMs` is `z.number().int()`) restores the artist's per-frame timing; it is one number in `pet.json`. Source: plan Task 8 Step 6 (plan:1753); `carry-forward:85-91`; ruling at `progress:277`. **Judgement** — "whether the slump reads as languid or as sluggish"; neither setting is wrong, but a *changed* pace should not pass unremarked.

9. **Check reduced motion.** System Settings → Accessibility → Display → **Reduce motion** on. Expected: the pet keeps idling (it is the one element carved out of the global kill rule) but **stays at home** — `⌃⌥F` and `⌃⌥P` no longer move it. Turn it back off. Source: plan Task 8 Step 6 (plan:1755). **Verification.**

10. **Use the fault diagnostics if any of the above fails.** **Blank box** → the sheet failed to load (check `background-image` in the injected `<style>` tag and that the `.webp` is in the bundle). **One static frame** → the `step-end`/selector contract in Task 2 is wrong. **Freezes entirely with Reduce Motion on** → the `*:not(.pet-sprite)` carve-out in `globals.css` did not apply. Source: plan Task 8 Step 6 (plan:1757). **Verification.**

### Task 9 — the pet becomes the pointer (source: plan Task 9 Step 2, `Run: pnpm tauri dev` at plan:1793)

1. **Exercise the five pointer-dependent shortcuts.** Source: plan Task 9 Step 2 (plan:1793-1802).
   - `⌃⌥P` (point here) → the pet walks to the pointer and stays (the `point_at` path).
   - `⌃⌥F` (follow) → the pet tracks the mouse (also the follow-latency judgement below).
   - `⌃⌥D` (go home) → the pet returns to bottom-centre.
   - `⌃⌥H` (toggle cursor) → the pet disappears and reappears.
   - `Alt+Space` → the assistant bar opens; the pet keeps animating.
   Expected: all five behave as they did with the triangle, but with a walking pet. Reference values: these five are the pointer-dependent subset; the app registers **seven** shortcuts and the other two (`⌃⌥T` greet, `⌃⌥S` stop-actions) are covered by Task 8's pose-table step and cannot be regressed by deleting the triangle. **Verification.**

2. **Judge follow latency — do it here, while `PointerCursor`'s numbers are still quoted in the carry-forward.** Reference values: `PointerCursor` used `duration-100` while following and `duration-500` otherwise; the pet's rig carries a flat `duration-500` for every mode (`Pet.tsx:119`, no mode branch); with a ~**60ms** cursor poll restarting a **500ms** ease-out the pet converges only part-way between polls and visibly trails the pointer — roughly **170ms** of travel — which is "a float, not a lag that settles". If it reads as sluggish, mirror `mode === "following" ? "duration-100" : "duration-500"` on the rig and record it. Source: plan Task 9 Step 2 (plan:1795); `carry-forward:57-69`; rulings at `progress:240`, `progress:297`. **Judgement** (an eye call no agent in the run could make — both the implementer and the reviewer are barred from `pnpm tauri dev`). `carry-forward:57-69` keeps this open as a manual checklist item "doable at any later human pass" and records that Task 9 itself "recorded no outcome for it, and should not be read as having judged it".

### Task 10 — the panel rides the pet (source: plan Task 10 Step 4, `Run: pnpm tauri dev` at plan:1870)

1. **Check the panel in its docked default.** Expect the panel beside the pet at bottom-centre, showing live cpu / mem / temp. Source: plan Task 10 Step 4 (plan:1871). **Verification.**

2. **Check the panel hides while the pet travels.** Press `⌃⌥F` or `⌃⌥P`: the panel disappears and only the pet travels. Source: plan (plan:1872). **Verification.**

3. **Check the panel returns with the pet.** Press `⌃⌥D`: the panel reappears with the pet at home. Source: plan (plan:1873). **Verification.**

4. **Judge the `⌃⌥D`-from-the-far-right misplacement.** Press `⌃⌥D` from the far right of the screen: the panel mounts on the pet's right while the pet is still travelling home. Reference values: `panelOnLeft` reads `target` (the point the pet is travelling *to*) while the rig renders a **500ms** `transition-[top,left]`, so the panel is misplaced for a **~100ms** interval (`carry-forward:130-137`, `progress:309`) — the step bullet itself says "settling within ~150ms" (`plan:1874`, and `plan:1865` says "~100ms and self-correcting"). The misplacement is real, reachable and self-correcting; phase 5's wander is where the flip becomes structural. Source: plan Task 10 Step 4 (plan:1874); `carry-forward:130-137`; ruling at `progress:309`. **Judgement** — "Judge whether that brief misplacement is acceptable". Do **not** report the flip's absence as a bug (see the Resolved list).

5. **Judge whether the memory `Metric` is cramped.** The panel is now **240px** where the retired overlay HUD was **340px**, leaving **~100px** for the memory metric's column after the Gauge and `gap-4`; check that the `GB` figure is not touching the panel's right edge. Reference values: the fit is "an estimate from font metrics, not a measurement" (`plan:1875`; `carry-forward:144-146`: "An estimate from font metrics says the value and unit fit with single-digit-pixel slack"). Source: plan Task 10 Step 4 (plan:1875); `carry-forward:144-146`. **Judgement.**

6. **Confirm the live values and the click-through.** Confirm the numbers still update once a second, and that clicking anywhere still reaches the app underneath — the pet must not have made the window interactive (spec §9). Source: plan Task 10 Step 4 (plan:1876). **Verification.**

7. **Glance at whether the pet reads as pasted-on.** `drop-shadow-lg` was dropped with the triangle: `PointerCursor`'s svg carried it, and the pet's rig and sprite carry neither. Reference values: it is one class on `Pet.tsx:119`; if the pet reads as pasted-on rather than part of the scene, this is the first thing to try (`carry-forward:70-75`). Source: `carry-forward:70-75`. **Judgement** (an undeclared visual delta from the previous indicator, and the spec is silent).

### Task 11 — retire the `overlay` window (source: plan Task 11 Step 4, `Run: pnpm tauri dev` at plan:1943)

The automated halves of this step are `pnpm test`, `pnpm exec tsc --noEmit` and `cargo check --manifest-path src-tauri/Cargo.toml` (plan:1940-1942) and are not human checks. The human checks are:

1. **Confirm the app launches with no panic** — in particular no `the 'overlay' window is declared in tauri.conf.json` panic, "which is what a half-finished removal produces". Source: plan (plan:1945). **Verification.**

2. **Confirm the pet and panel are intact.** The pet idles at bottom-centre with the panel beside it. Source: plan (plan:1946). **Verification.**

3. **Confirm the stats still update once a second** (the `useSystemStats` poll is unchanged). Source: plan (plan:1947). **Verification.**

4. **Confirm every global shortcut still works.** Press all of them: `Alt+Space` (toggle assistant), `⌃⌥P` (point here), `⌃⌥F` (follow), `⌃⌥D` (go home), `⌃⌥T` (talk test), `⌃⌥H` (toggle cursor), `⌃⌥S` (stop actions), plus `⌃⇧Q` to quit. Reference values: there are **seven** global shortcuts (verified against `src-tauri/src/lib.rs:21-30`), and an earlier draft of this step named only four; `⌃⌥S` matters most here — "it is the stop path Task 7 wired to the pet's `error` pose, and retiring the overlay window must not take it out". Source: plan (plan:1948); ruling at `progress:193`. **Verification.**

5. **Confirm `⌃⌥H` hides the pet and the panel together**, and that pressing it again brings both back. Reference values: this is deliberate and a change from today, where the overlay window's HUD stayed on screen while `⌃⌥H` hid only the pointer triangle; also confirm `Alt+Space` — which forces `cursorVisible` true in `store.ts` — brings the panel back rather than leaving it stranded. Source: plan (plan:1949); `progress:295`, `progress:300`. **Verification.**

6. **Confirm click-through still works** — clicking through to the app underneath. Source: plan (plan:1950). **Verification.**

### Resolved — do not check

These were real checklist items in the sources but a later task (or a ruling) resolves them. They are kept here with the reason so they are not re-reported.

- **Two stats surfaces in the interim (Task 10).** Until Task 11 Step 3 collapses `App.tsx`'s non-assistant branch, `App.tsx` still renders `<Hud />` for the live 340×156 `overlay` window while the pet's rig renders its own panel, so "the panel was reparented" is only literally true after Task 11. `progress:306` puts "both" interim states on the manual checklist so that a human running `pnpm tauri dev` *between* the two tasks does not file the correct state as a regression; **Task 11 retires the `overlay` window and this resolves.** Sources: `progress:306`, `progress:315`; `carry-forward:150-154`, `:156-159`.
- **The overlay window's lost drag affordance (Task 10).** Task 10 Step 1 removes `Hud.tsx`'s only draggable affordance (`startDragging`), so in the interim the small HUD "can no longer be dragged". **Task 11 retires the window itself, which resolves.** Sources: `progress:306`; `carry-forward:150-154`; ruling at `progress:291` (removing the now-dead `core:window:allow-start-dragging` permission is a Task 11 item).
- **The flip check (Task 10).** The plan's Step 4 check for the panel flip is unsatisfiable in phase 3: `panelVisible` is `mode === "docked"` and docked resolves to `HOME_POINT` (x = 500) without consulting the pointer, so `panelOnLeft` (`target.x > 600`) is never true, and `⌃⌥P` sets `pinned`, which *hides* the panel. The check was removed rather than repaired. Sources: plan (plan:1865, plan:1874); `carry-forward:138-143`; rulings at `progress:309`, `progress:311`.
- **The pointer observed twice (Task 8 carry-forward item).** `useCursorPosition` had two callers from Task 8 until Task 9; the reviewer confirmed by grep that it has exactly one caller after `490e460`. **Closed; it was never a GUI check**, and is listed only so it is not re-derived. Source: `carry-forward:52-56`.

### Cannot be checked without a WebKit run

Every measurement behind the CSS sprite mechanism was taken in headless **Blink**, while the app ships the platform webview — **WKWebView on macOS**, which is `darwin`, the only platform this run developed or verified on (`carry-forward:103-115`; ruling at `progress:286`). The four fix-round findings (`forwards` inertness, the resting frame, the pose not changing at the end, the loop boundary showing frame 0) were all measured in Chrome; the Web Animations *model* argument for engine-independence (infinite iteration progress is `(t / D) mod 1`, so the 100% value is unreachable at every `t`) holds "**if** WebKit implements that clause faithfully", and nobody has run it. So the pose items on this list are not ceremonial repetition of an automated result: on WKWebView they are the **first execution of this mechanism anywhere**, and a WebKit divergence would look exactly like the bug round 4 was fixing. Cheap to close, since `pnpm tauri dev` is already on the checklist.

- **Does the idle row animate at all, or sit on one frame?** Reference: the `step-end`/selector contract (`i/N × 100%` selectors, UA-synthesized `to`); one static frame means the Task 2 contract is wrong. Source: plan (plan:1757); `carry-forward:103-115`.
- **Does the hot slump hold its deepest slumped frame, or stand up?** Reference: cell (5,4) = the deepest slump, measured in Blink as `-576px -780px` at `t = 1100`, `t = 1219` and on `finish()`; with the static declaration stripped the same `finish()` reverts to `0% 0%` = cell (0,0) ("the bug reproduced under control"), and stripped *plus* `forwards` also holds `0% 0%`. Source: `progress:274`, `progress:282`; `carry-forward:100-102`, `:103-115`. **Verification.**
- **Does a finite animation settle on its own row's pose rather than cell (0,0)?** Reference: `keyframes.ts` emits `background-position: ${rest}` before the animation line, with `rest = position(pet, animation, animation.frames - 1)`; the finite `greet` case rests at `(3,3)`. Source: plan Task 8 Step 6 (plan:1746); `progress:269`, `progress:282`.
- **Does the loop boundary misbehave?** Reference: the claim that a `runRight` pet flashed the `idle` row's first frame once per lap was **falsified** — the loop boundary shows the next lap's frame 0 with and without the resting declaration, because an infinite animation's synthesized `to` is never instantiated (`progress:275`). The surviving, narrower benefit to look for is that a state where nothing drives the element shows a pose from the animation's *own* row rather than cell (0,0).
- **Does the alert row's held frame (4,4) look like a settled pose?** Reference: visible for at most one frame; `alert` is returned 24 times across all 1920 ladder inputs but never with `spent === "alert"` or a warn/hot `previousTone`. Source: `carry-forward:92-99`; `progress:272`, `progress:274`.
- **Does the clamp hold at all four edges under WKWebView?** Reference: `clamp()`'s mixed `px`/`%`/`calc()` syntax; in Blink the arithmetic was evaluated at 1280×832 with a 144×156 pet (home `x 568..712, y 634.4..790.4`; top `y 0..156`; bottom `y 676..832`; left `x 0..144`; right `x 1136..1280`), but that is "arithmetic on the formula, not a rendering proof". Source: `progress:230-231`; `carry-forward:48-51`, `:100-102`. **Verification.**

### Confidence and source conflicts

What I could not determine from the sources:

- **How many rulings there are.** The brief said "roughly 30"; grepping `^Ruling` in `progress.md` returns **62** lines, and I extracted all 62. Two of those do not literally begin `Ruling:` — `progress.md:309` opens `Ruling (I1):` and `progress.md:310` opens `Ruling (I2, plan text):`; both are plainly rulings and both are included. (A bare `^Ruling:` grep would return 60.) One further ruling is recorded inline mid-line and is **not** caught by `^Ruling` at all: `progress.md:291` ("Ruling: **removing the permission is a Task 11 item, not a Task 10 one** …"). It is not in Section 1 because the instruction scoped Section 1 to lines beginning with `Ruling:`; it is referenced in Section 2 under the resolved drag-affordance entry.
- **Whether the plan's Task 10 Step 4 still carries the two-interim-states item.** `progress:306` says both interim states (two stats surfaces; the undraggable HUD) "belong on the manual checklist", and `progress:311` says the Step 4 checklist item is now "reachable-only" with two different things asked in its place (the `⌃⌥D` offscreen stretch and the 240px `Metric`'s tightness). As the plan now stands, Task 10 Step 4 (plan:1867-1876) contains no two-stats-surfaces or dragging item, and the carry-forward does not list it as a checklist entry either. I therefore recorded it under "Resolved — do not check" on the strength of `progress:306` / `progress:315`, but the plan text and the ledger do not fully agree about whether it was ever added.
- **The exact commit for the `manifest.test.ts` comment reword** that ruling at `progress:125` parked to Task 8: `progress:221` says Task 8's implementer corrected it, `progress:242` confirms the reworded comment, but neither names the commit; I attributed it to Task 8's implementation commit `d4ee727` on the strength of `progress:221` alone.
- **Whether Task 7's Step 6 "no crash" check is still wanted at all.** Ruling at `progress:181` tells the implementer to skip Step 6 and says the check joins the accumulated checklist; ruling at `progress:192` then places the *pose* verification in Task 8's Step 6. The plan still carries the Task 7 check (plan:1408-1409) and nothing retires it, so I kept it live rather than resolved.

Where the sources disagree with each other:

- **The `⌃⌥D`-from-the-far-right misplacement: ~100ms versus ~150ms.** `plan:1874` (Task 10 Step 4) says "settling within **~150ms**"; everything else says **~100ms** — `plan:1865` ("~100ms and self-correcting"), `progress:309` ("The ~100ms `⌃⌥D`-from-the-right case stays on the human checklist") and `carry-forward:130-137` ("a ~100ms misplacement on a `⌃⌥D` return from the far right"). The reference value is load-bearing for the judgement, and the plan's own two passages disagree.
- **Whether `pnpm build` counts as evidence.** `plan:35` (Execution Notes) and `plan:1941` (Task 11 Step 4) say automated evidence is `pnpm test` + `pnpm exec tsc --noEmit` (plus `cargo check`), and Task 11 Step 4 deliberately excludes `pnpm build`; but `progress:226` and `progress:230` rely on `pnpm build`'s emitted CSS as "the only automated proof" that a Tailwind class was emitted at all (Tailwind silently drops an unknown utility, so a typo'd class typechecks clean). The plan and the ledger describe different evidence sets for the same run; the residual risk is left to the human eye for the *inline* `clamp()` style only (`progress:230`).
- **`startDragging`'s status as dead privilege.** The carry-forward records that an earlier version of its own note claimed the permission was already dead and that this "was false (corrected 2026-10-16)", and that removal belongs to Task 11 (`carry-forward:28-37`); ruling at `progress:291` says the same. The two now agree with each other but disagree with `progress:53`'s R4-era assumption that Task 8's task list removed the caller — `progress:291` states `git log -S "startDragging" -- src/` shows Task 8 removed no drag caller at all. Noting it because the correction lives in one source only.
- **What the slump's hold looks like if the fix is undone.** Ruling at `progress:238` (`forwards` on the finite branch only) was superseded (`progress:259-263`), and the carry-forward explains the hold via the static resting `background-position`; `progress:249` also records that the round-3 report's false premise was corrected *in place* rather than rewritten. Anyone reading `progress:238`, `progress:244-246` or `plan`'s older mentions of `forwards` without reading on will get the pre-falsification story.



---

## Carry-forward to the final review

Items deliberately **not** fixed in their own task, each with where it came from and what
deciding it costs. Started during Task 8; append as later tasks park things.

The final review consumes this list; nothing here should be re-derived from scratch, and
nothing here should be re-reported as new.

### Art and licensing

- **The prototype sheet is 2.24 MB** (`src/assets/pets/mimo/spritesheet.webp`) and ships in
  the bundle. Fine for prototyping; a packaging concern before any release.
- **The MIT notice is not carried into a packaged build.** `src/assets/pets/mimo/README.md`
  records provenance and the revision pin, but nothing surfaces the license in the app or the
  bundle. Required for MIT redistribution.
- **`music-player-buddy/` must never ship.** Untracked deliberately; a catalog pet from
  `openpets.dev`, i.e. prototype art, not licensed for this project. Worth a check that no
  build step globs it.
- **The original art swap is a stated user intent**, so the manifest's art-facing rules are
  load-bearing rather than incidental: a finite animation holds its last frame, so its row
  must *end* on the pose to be held (Task 2); a pet must declare `idle` (Task 1); `rows`
  should be declared so a hand-authored `row` that points at no art fails at parse (Task 3).

### Task 8 (sprite pet renders and idles)

- **`clampAxis(+Infinity) → 0`.** A degenerate input rather than a reachable one, noted
  because it is silent.
- **`core:window:allow-start-dragging` is not dead yet — an earlier version of this note said
  it was, and that was false** (corrected 2026-10-16). `Hud.tsx:19` calls
  `getCurrentWindow().startDragging()` and the permission is still declared at
  `src-tauri/capabilities/default.json:11`; `git log -S "startDragging" -- src/` shows Task 8
  removed no drag caller at all. What is true is narrower: **Task 10 deletes that affordance,
  making it the last caller**, so from Task 10 onwards the permission is dead privilege —
  declared, grantable, and used by nothing. Removing it belongs to **Task 11**, where
  `cargo check` is already part of the evidence, so a capability-file change can be verified
  by a build instead of by hope. Recorded as a Task 11 item rather than a Task 10 one for
  exactly that reason.
- **The single-`pet-anim-*`-class invariant** is upheld by `PetSprite` composing
  `pet-sprite` plus exactly one animation class, but nothing enforces it; a future crossfade
  that stacks two classes silently yields whichever the manifest declared last.
- **`spent` is a single slot.** Only one one-shot name can be suppressed at a time. With the
  three `oneShot: true` rungs mutually exclusive in practice this is not reachable today.
- **`alert` on startup is intended, not accidental** — a machine already warm when the pet
  first appears alerts once, because nothing has acknowledged it yet. Pinned by a test.
- **`greet`'s 1400ms entrance must finish inside `talking`'s 3000ms** or §10.3's fall-through
  stops being visible. Undocumented coupling between `pet.json`, `keyframes.ts` and
  `useAssistant.ts:17`, with no test and no comment. Cosmetic if it inverts.
- **The clamp decouples the pet from the coordinate inside two bands** (y ≤ 187.5 grid at
  144×156, and the outer 72px each side). The pet stays wholly on screen but stops moving
  while running on the spot. Accepted cost, and the one thing the manual checklist asks the
  human to *judge* rather than verify.
- **The pointer is now observed exactly once** — `Pet.tsx:37`. It was twice from Task 8 until
  Task 9; the reviewer confirmed by grep that `useCursorPosition` has exactly one caller after
  `490e460`, so this item is **closed** and listed only so the final review does not re-derive
  it from the older note. (TanStack deduped the identical query key, so IPC was unchanged
  either way.)
- **Follow latency is uncalibrated, and it is a human eye judgement that no agent in this run
  can make.** `PointerCursor` used `duration-100` following and `duration-500` otherwise; the
  rig carries a flat `duration-500` (`Pet.tsx:119`, no mode branch), so the pet trails the
  pointer by roughly 170ms of travel. Two honest corrections to how this was written earlier:
  (a) the "deadline" — Task 9's Step 2, which deleted the comparison file — was never
  enforceable, because the judgement needs `pnpm tauri dev` and a human eye; the implementer
  and the reviewer are both barred from it and neither failed by not doing it. (b) Nothing was
  actually lost at that deadline, because the reference values were quoted into this file
  *before* the deletion: `PointerCursor.tsx` read
  `const speedClass = cursorMode === "following" ? "duration-100" : "duration-500";`, verified
  against source on 2026-10-16. So this stays open as a **manual checklist item**, doable at
  any later human pass, rather than a task that closed wrong. Task 9 recorded no outcome for
  it, and should not be read as having judged it.
- **`drop-shadow-lg` was dropped with the triangle.** `PointerCursor`'s svg carried it; the
  pet's rig and sprite carry neither. Defensible — the sprite is its own art and a CSS drop
  shadow on a transparent sprite can look like a halo — but it is an undeclared visual delta
  from the previous indicator, and the spec is silent. Worth one glance on the checklist:
  if the pet reads as pasted-on rather than part of the scene, this is the first thing to try,
  and it is one class on `Pet.tsx:119`.
- **`gaze` is never requested** by any ladder rung. §8.2 declares it; the plan's scope
  (phases 1–3) does not drive it. Phases 4–6 territory.
- **Three non-adjacent rung orderings are unpinned by tests** (rungs 1↔2 and 6↔7 are pinned
  by construction; the pairs that needed cases got them in Task 6's fix round).
- **`slump` declares 5 of row 5's 8 frames**, so the arc's rising frames 5–7 never play. That
  is the point (the hold must be the deepest slump) but it is a visible choice: the entrance
  descends and stays down rather than descending and recovering. Reversible by one number in
  `pet.json`, and re-litigable when the original art is drawn — where the cheaper form is to
  end the row on the held pose.
- **The trim also changed the slump's cadence, and that is a pace judgement for a human.**
  `frames` went 8 → 5 while `loopMs` stayed at 1220ms, so the descent runs at **244ms/frame**
  where the artist drew **152.5ms/frame**. The total is 2 × 1220ms either way — the same as
  the untrimmed version — so this changes the pace *inside* the gesture, not its length.
  Setting `loopMs` to **762** (not 762.5: `loopMs` is `z.number().int()`) restores the
  per-frame timing. Neither is wrong — it is an eye judgement about languid versus sluggish —
  so it is a named Step 6 item rather than a decision taken here. One number either way.
- **`alert` also now holds its last frame**, and frame (4,4) has never been looked at. Checked
  rather than fixed: alert's rung needs the rising edge *and* `spent !== "alert"`
  (`state.ts:32-39`), so the ladder falls through to a different name on `animationend`, the
  class changes, and the hold is visible for at most one frame. Only the hot slump
  (`oneShot: false`, `state.ts:31`) keeps its class, which is why it is the one that matters.
  That single frame is now the alert row's settled pose instead of the cell-(0,0) flash it
  replaced, so the change improves it — but if the original art wants a specific alert hold,
  the same "the row must end on the held pose" rule applies.
- **Nothing automated proves the rendered pose.** The suite sees generator *strings*; `tsc`
  sees types. The slump hold, the loop-boundary behaviour, and the clamp bands remain human
  checks, and the fix-round reports say so rather than implying the green suite covers them.
- **Every measurement of the CSS mechanism was taken in Blink, and the app ships WebKit on
  this machine.** Tauri 2 uses the platform's own webview — WKWebView on macOS, which is
  `darwin`, the only platform this run has been developed or verified on. The four fix-round
  findings (the `forwards` inertness, the resting frame, the pose not changing at the end, the
  loop boundary showing frame 0) were all measured in headless Chrome. The reviewer derived
  item 1 from the Web Animations *model* as well — infinite iteration progress is
  `(t / D) mod 1`, so the 100% value is unreachable at every `t` rather than at whichever
  instant an engine happens to sample — which makes it engine-independent *if* WebKit
  implements that clause faithfully. Nobody has run it. So the manual checklist's pose items
  are not ceremonial repetition of an automated result: on WKWebView they are the first
  execution of this mechanism anywhere, and a WebKit divergence would look exactly like the
  bug the round-4 review was fixing. Cheap to close: `pnpm tauri dev` is already on the
  checklist, and the slump hold is one of its steps.

### Task 7 (activity writers)

- **No automated test covers `stopActiveAgentRun`, `askAssistant`, or `runTool`.** The
  terminal-state writes — including §10.2 row 5's "or was stopped" half — are verified by
  reading only. The highest-risk untested surface in the run.

### Task 4 and Task 5

- Parked Minors from their reviews, listed in the ledger under those tasks.

### Task 10 (the panel rides the pet)

- **The flip's input is the destination, not the rendered position — and phase 5 is where that
  bites.** `panelOnLeft` reads `target`, the point the pet is travelling *to*, while the rig
  renders a 500ms `transition-[top,left]`. Today that is only reachable as a brief
  misplacement on a `⌃⌥D` return from the far right (the panel mounts on the right of a pet
  still near the edge, running 180px past the window until the pet has come that far in —
  ~100–150ms at 500ms depending on the display's width). In phase 5 it becomes structural: on a leftward wander leg from the
  right side the panel would be placed by the arrival point while the pet is still crossing,
  i.e. offscreen for the first part of the leg. The fix is to key the side off the pet's
  rendered/clamped pixel position rather than `target` — a small change, in phase 5's file,
  and the reason this is a carry-forward rather than a Task 10 patch.
- **The guard is dead code in phase 3, verified rather than assumed.** `panelVisible` is
  `mode === "docked"` and `resolveLocomotion` never consults the pointer on the docked path,
  so `target` is always `HOME_POINT` (500, 950) whenever `panelOnLeft` is evaluated. It stays
  because spec §11 phase 3 asks for the flip and §11 phase 5 is where it becomes live. The
  plan and brief now say so, and the Step 4 check that claimed `⌃⌥P` would flip it has been
  replaced — that check was unsatisfiable, since `⌃⌥P` sets `pinned`, which hides the panel.
- **The panel is 240px where the retired overlay HUD was 340px**, leaving ~100px for the
  memory metric's column after the Gauge and `gap-4`. An estimate from font metrics says the
  value and unit fit with single-digit-pixel slack. On the checklist for a human's eye.
- **`Metric`'s `title` tooltip is now unreachable** (the panel inherits `pointer-events: none`).
  It was reachable in the overlay window, which was *not* click-through. Small, but it is the
  one capability lost that Step 1 had not already removed.
- **The two-surface interval is transient but the ordering is load-bearing.** From Task 10
  until Task 11 there are two `<Hud />` render sites: `App.tsx`'s non-assistant branch (the
  live 340×156 overlay window) and the panel in the pet's rig. If Task 11 were dropped or
  reordered, Task 10 alone would leave an immovable always-on-top HUD behind, because Step 1
  removes that window's only draggable affordance while the window still exists.
- **One nuance that narrows rather than widens the spec's anti-goal.** The two interim panels
  poll `["system-stats"]` in *separate webviews*, so they hold separate caches and can differ
  by a sample — but the pet and *its* panel share one window and one cache, so §4's "pet and
  panel disagree" is structurally impossible for the new panel. The residue is the stranded
  overlay HUD, which Task 11 deletes.

### From the independent phase 1–3 audit (run after Task 11)

- **The art swap is a code edit, not a drop-in — and the user named art-swapping as a hard
  requirement.** `Pet.tsx:3` hardcodes `import spritesheetUrl from "../../assets/pets/mimo/spritesheet.webp"`,
  while the manifest's `spritesheet` and `displayName` fields are validated by the schema
  (`manifest.ts:14-15`) and then read by nothing — only `pet.id` is consumed. §8.2 says a pet is a
  directory whose `pet.json` names the sheet, so today that field can name a different file, or a
  file that does not exist, and nothing fails. The user's own words make this the highest-value
  follow-on item rather than a nicety: "first use this later then i will create my own". The fix is
  `import.meta.glob` over `src/assets/pets/*/` plus a resolution that fails loudly on a missing
  sheet — which is also what makes a pet swappable without touching `src/`.
- **§12's "single `petScale` token" is half true.** `PET_SCALE` scales the sprite
  (`keyframes.ts:3`); the panel is a hardcoded `w-[240px]` with literal `ml-3`/`mr-3`
  (`Pet.tsx:187`), unrelated to that token. §12 calls it a one-line taste knob, so this is small —
  but the "single token" claim is false as built.
- **The flip convention shipped anchored on the wrong row, and the review of the fix caught it.**
  Recorded here because the *first* fix (`flip = facesLeft`, row fixed to `runRight`) was committed
  at `e8a1060` and its own reviewer showed it left the sheet's six left-facing **pose** rows inverted
  — the same moonwalk on a higher rung, reachable by an ordinary gesture (working/thinking/waiting
  while travelling). The sheet's majority facing is *left* (head-band-minus-feet-band lean, over
  each animation's declared frames: −0.040 idle, −0.139 `runLeft`, −0.032 greet, −0.040 slump, −0.045
  waiting, −0.042 working, −0.046 thinking, against **+0.125** `runRight`; the art's backpack measured
  independently agrees in sign row by row), so the correct anchor is the poses: row `runLeft`, mirror
  `flip = !facesLeft`. That fixes **seven of the eight rows in use**
  at zero art cost — the third option the first fix's author missed while ruling the rest deferred.
  The first fix was not a regression (the old `flip={facesLeft}` was identical for non-run names); it
  was an incomplete fix, and the defect class was already live.
- **`alert` needs a redraw whichever way a replacement sheet goes.** It disagrees with itself: frame
  0 faces left, frames 1–4 face right (pack measure: +0.116 on frame 0, then −0.088 to −0.107 on frames
  1–4). No single convention is right for it, so it cannot be fixed by picking an anchor. The lean
  measure is unusable on this row — the vertical bob moves the body across the fixed head/feet bands
  (frame 2 has 3402px in the head band and 0 in the feet band; frame 4 the reverse) — which is worth
  knowing before anyone re-measures it and reads that as the facing flipping. It is a one-shot and the last frame is held for at most one frame, so the cost
  today is one wrong-facing flash; folded into the art decision below.
- **The principled phase-4+ shape is a manifest-declared native facing per animation** — `"facing":
  "left" | "right" | "mirror-of"` on each animation entry, with `resolveSprite` reading it instead of
  applying a convention. That removes the choice rather than re-making it, and it is what survives a
  mixed sheet (the current sheet already is one). The convention as shipped is anchored to *this*
  prototype art, so a replacement sheet drawn facing right would silently invert every row — the same
  bug, one art revision later. The plan's Task 8 note and spec §8.3's new note both say so.
- **The art-swap documentation must state the run rows' requirement.** `resolveSprite` hardcodes
  `runLeft` as the row for `"run"` and depends on the pose rows sharing its facing. Neither is
  expressed in `pet.json`, in `manifest.ts`'s schema, or in `src/assets/pets/mimo/README.md` — so a
  new sheet that satisfies the schema can still render every row backwards, with nothing failing.
  This pairs with the `import.meta.glob` art-swap item above: both are about the swap being a code
  edit guarded by nothing.
- **`facesLeft` is derived from the *previous target*, not the previous rendered position, and the
  mirror it drives now affects every row.** `resolveLocomotion` compares against `previous.current`,
  which `Pet.tsx:64-67` updates in an effect *after* render, so a target that converges and jitters
  by a few grid units — or an alternating follow sample — can flip `flip` on successive renders while
  a pose row (working/thinking) holds. Before this fix only the run row showed it; now every mirrored
  row does. Nothing automated can see it (a node suite has no renderer), so it is one human look:
  follow leftward with a tool running and check the pet does not strobe. Not fixed here because the
  fix is a transition-aware position source, which phase 3 cannot verify visually.
- **`pnpm build` is not required evidence anywhere, on purpose.** The Execution Notes name
  `pnpm test` + `tsc` (+ `cargo check` in Task 11) and Task 11 argues explicitly against `pnpm build`
  for its own purpose. Task 8's fix round used the build's emitted CSS *once* to confirm a Tailwind
  class ships, which is opportunistic rather than a contradiction — but the ledger reads as though it
  were required, so it is clarified here rather than filed as an inconsistency.
- **Two more stale nouns, both ruled loose-but-true by the Task 11 reviewer.** `stats.rs:46`
  ("worth serving rather than taking the overlay down") sits beside `stats.rs:1`, and
  `README.md:32,58` still name the retired window. The README was already stale before this task —
  it documents `src/App.css`, which does not exist — so it is a follow-on cleanup, not a Task 11 gap.
- **`core:window:allow-start-dragging` is now a live grant with no consumer.** Confirmed by the
  reviewer from the tree: no call site, no `data-tauri-drag-region`, and the frontend's only
  `@tauri-apps/api` imports are `invoke` and `listen`. Removing it is a capability-file change, so it
  is verified by a build — which is why it was deferred rather than done inside Task 10 or 11.

### Process

- **Three fix rounds on Task 8 fixed the anchor, then the clamp, then reached for a
  `forwards` that could not work** — while the plan asserted the hold without naming *which*
  pose, and the manifest declared a row whose last frame contradicts it. Every round was
  locally correct; the specification of the behaviour was not. Paired with the clipping story
  (a bug that passed `tsc`, 76 tests, self-review, *and* a fix round), it is the concrete
  argument for why the manual acceptance checklist is load-bearing rather than ceremonial.
