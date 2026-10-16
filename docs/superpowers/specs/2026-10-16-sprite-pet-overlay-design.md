# Sprite Pet for mimo — Design

**Date:** 2026-10-16
**Status:** Draft for approval
**Author:** brainstorming session (Sidharth E + Claude)

---

## 1. Intent

mimo currently shows a 340×156 stats panel parked in a screen corner, plus a
separate fullscreen click-through assistant layer that draws a triangle cursor,
a speech bubble and a prompt bar.

We want the stats to be carried by a **cute animated sprite pet** that lives on
the overlay: it runs around the screen, the stats panel travels with it, and
messages appear as a bubble above its head. The pet is also the face of the
assistant, and eventually replaces the pointer shape itself.

The point is not decoration. A CPU percentage is a number you have to read and
interpret. A pet that gets visibly tired is a reading you get for free, at a
glance, without leaving the game. The number stays available in the panel for
when you want precision; the pet is the fast path.

**Origin:** the user pointed at [openpets.dev](https://openpets.dev) and asked
for that class of animation in mimo. Substantial reference work was done against
their open-source implementation (`OpenPetsHQ/openpets`, MIT) — see §5.

---

## 2. Goals

1. An animated sprite character on the overlay, driven by a sprite sheet.
2. The pet **roams** the screen on its own, and the stats panel **moves with it**
   as one object.
3. The pet's animation state is driven by the same system stats the HUD already
   reads, so pet mood and panel colour can never disagree.
4. The pet absorbs the existing pointer: `docked` / `following` / `pinned`
   become locomotion modes rather than a separate arrow.
5. Messages from the assistant appear as a bubble anchored to the pet.
6. Pet art is **data, not code** — swapping in a different pet is dropping in a
   file, with no code change.
7. Prototype on the MIT-licensed OpenPets default pet; the user will author
   their own pet later, and that swap must be trivial.

## 3. Non-goals

- No new Rust subsystems. The pet is a frontend concern; Rust keeps doing
  windows, stats, cursor and actions.
- Not a general animation engine. One pet, one sheet, one player.
- Not a physics toy in phase 1. Gravity/bounce is explicitly out of scope (see
  §5.3 for why we are not copying theirs).
- Not replacing the numeric readout. The panel keeps showing numbers.
- No pet marketplace, plugin SDK, LAN pets, or multi-pet support.
- Not the OS cursor replacement. That is a later, separate piece of work (§11).

## 4. Anti-goals

These are outcomes that would count as failure even if the feature "works":

- **Pet and panel disagree.** If the gauge is red while the pet sleeps, the pet
  is lying and stops being trustworthy. Both must read one source of truth.
- **Stutter.** A pet that visibly steps rather than runs is worse than no pet.
- **Pet fights the user.** It must never cover what the user is reading or
  clicking, and must never steal clicks from the game underneath.
- **Art swap requires code.** If changing the pet means editing a component, the
  design has failed its main goal.
- **CPU cost.** A transparent fullscreen window animating a sprite must not
  measurably load the machine it is reporting on.

## 5. Reference: what OpenPets does, and what we take

Read from `OpenPetsHQ/openpets` (MIT, TypeScript, Electron) at `main`,
2026-10-14.

### 5.1 What we take

**The atlas contract.** A spritesheet is a grid of `192 × 208` cells, 8 columns:

| Version | Rows | Sheet size | Notes |
|---|---|---|---|
| v1 | 9 | 1536 × 1872 | The nine standard animations |
| v2 | 11 | 1536 × 2288 | Adds rows 9–10: 16 gaze directions |

Rows are animations, columns are frames. Unused cells in a row are transparent.
The sheet carries an alpha channel.

Their standard rows, in order:

| Row | Name | Frames |
|---|---|---|
| 0 | idle | 6 |
| 1 | running-right | 8 |
| 2 | running-left | 8 |
| 3 | waving | 4 |
| 4 | jumping | 5 |
| 5 | failed | 8 |
| 6 | waiting | 6 |
| 7 | running | 6 |
| 8 | review | 6 |
| 9–10 | gaze, 16 sectors | 8 + 8 |

**The reaction layer.** `defaultReactionToSpriteState` maps a semantic
vocabulary (thinking, working, testing, success, error, celebrating…) onto that
fixed sprite vocabulary. This is the pattern the whole design rests on: **the
code names intentions; the sheet names drawings; one table connects them.** Our
intentions come from system stats and assistant state instead of coding agents.

**Directional flip rules.** They flip with `scaleX(-1)` — and then the bugs
appear, which they solved and documented:

- `mirrorDirectionalSpriteState` — a flipped pet plays `running-right`
  visually backwards, so a flipped pet must use the **opposite** row.
- `mirrorCodexV2GazeIndex` — flipping also mirrors the gaze sector, so the gaze
  frame must be mirrored too.

Both rules are inherited verbatim in §8.3.

**The alpha hit-test.** `pet-alpha-hit-test` is how a click-through pet stays
clickable: test the cursor against the sprite's opaque pixels rather than its
bounding box. Worth knowing, **not** adopted yet — on a fullscreen stage it is not
sufficient to make a pet grabbable, for the reason in §9.

**Timing values.** idle loop 5500ms; run 1060ms; waving 700ms ×2 iterations;
jumping 840ms ×2; failed 1220ms ×2; running 820ms; review 1030ms; gaze ticker
100ms; gaze dead zone 24px; gaze idle reset 1200ms. Reasonable starting values
to match rather than invent.

### 5.2 What we do not take: their window model

OpenPets gives every pet its **own native OS window** and moves it. Their motion
engine runs at `loopIntervalMs = 16` and moves real windows. That forced:

- a shared ticker for all pets (`sharedTickerActiveForTesting`),
- `moveGeneration` counters to cancel in-flight moves,
- drag suppression,
- `fracX` / `fracY` **sub-pixel accumulators**, because integer window
  positions stall on slow moves,
- a `nan-guard`, a `single-writer` invariant, and a `gravity-seam` case for
  falling across monitor boundaries.

Every one of those is a workaround for animating a native window. Inside a
webview, a CSS transform interpolates sub-pixel at compositor rate for free.
**This is why mimo does not copy their window model.**

### 5.3 Why no gravity

Their gravity defaults to **off** (`defaultPetGravityEnabled = false`,
bounciness `0.5`, floor friction `0.3`) and is a plugin-toggled novelty. A pet
that must be dragged off the floor is a pet you resent. Locomotion is
walk-to-target interpolation.

## 6. Constraints from mimo's existing code

These are load-bearing; the design must fit them.

- **Two windows, two React roots.** `App.tsx` branches on `getCurrentWindow().label`.
  `overlay` = the HUD (340×156 at `32,32`, draggable, *not* click-through).
  `assistant` = fullscreen, `set_ignore_cursor_events(true)`, holds
  `PointerCursor`, `SpeechBubble`, `AssistantBar`, `ConfirmAction`.
- **Coordinate space is 1000 × 1000.** `GridPoint`; `HOME_POINT = { x: 500, y: 950 }`;
  CSS divides by 10 to get a percentage. The pet must use this same space — no
  third convention.
- **Thresholds already exist.** `WARN_PERCENT = 70`, `HOT_PERCENT = 90`,
  `WARN_CELSIUS = 80`, `HOT_CELSIUS = 92`, `toneFor() → "ok" | "warn" | "hot"`.
  The pet's mood must be derived from `toneFor`, never from new numbers.
- **Stats arrive at 1Hz** via `useSystemStats` (React Query, key
  `["system-stats"]`, `refetchInterval: 1000`). Sample fields: `cpuUsage`,
  `memoryUsed`, `memoryTotal`, `temperature: number | null`.
- **Temperature can be `null`.** Sensor availability varies; temperature-driven
  states must degrade gracefully, as the HUD already does.
- **Interactivity is toggled, not permanent — and turning it on focuses the
  window.** `set_interactive` sets `set_ignore_cursor_events(!interactive)` and,
  when `interactive` is true, calls `focus()` (macOS: `show_and_make_key()` on
  the `NSPanel`). Today it is only flipped on deliberate intent — the prompt bar
  is open (`useAssistant.ts`: `setInteractive(open || hasPending)`), a
  confirmation is pending, or a tool is about to drive the computer — so taking
  focus is correct there. It is **not safe to flip on hover.** See §9.
- **Cursor polling is conditional and fast.** `useCursorPosition(enabled)` polls
  at `CURSOR_POLL_INTERVAL_MS = 60` and only runs while
  `cursorVisible && cursorMode === "following"`. There is no always-on cursor
  poll to borrow.
- **The assistant can already command the pointer.** The `point_at` and
  `stop_pointing` tools call `pointAt()` / `goHome()` on the store, and real
  actions (`click`, `drag`, `scroll`) `pointAt` as a side effect. That is the
  model commanding the pet's position *before the pet exists* — §11 phase 2.
- **No animation dependency exists.** The only motion in the codebase is
  Tailwind's built-in `animate-bounce` (driven by `talking`) plus CSS
  transitions. There is no framer-motion, Lottie, or sprite library, and the
  player should stay dependency-free.
- **CSP is restrictive:** `img-src 'self' data:`. A spritesheet **cannot** be
  fetched from openpets.dev at runtime. Pet art must be bundled under
  `src/assets` (served as `'self'`) or inlined as a data URL.
- **`prefers-reduced-motion` currently kills all animation globally**
  (`globals.css`: `animation: none !important`). A CSS-driven sprite would go
  completely still for those users — and the same rule also kills `transition`,
  so the pet's roaming would *teleport* rather than stop. Both halves need a
  deliberate decision, not an accident — see §10.5.

## 7. Decisions already made (the user's)

1. **Sprite-based, frame-by-frame art.** Confirmed understanding of how it works;
   a sheet of frames is the chosen technique.
2. **A manifest per pet.** The user agreed the manifest is the right home for
   animation metadata. mimo cannot hardcode rows the way OpenPets does, because
   our state vocabulary is our own.
3. **Prototype on OpenPets art, author our own later.** This makes art-swap a
   hard requirement (§2 goal 6).
4. **The pet roams, and the panel moves along with it.** The panel is not a fixed
   widget with a pet near it.

## 8. Architecture

### 8.1 One window: the stage (my call — overrule if wrong)

The pet and the panel live **inside the existing fullscreen click-through
`assistant` window**, and animate with CSS transforms. The window never moves.

Rejected alternative: moving a small native window around the screen as the pet
runs. It is what OpenPets does and what the user's wording literally describes,
but §5.2 is the bill for it — a 60fps ticker, sub-pixel accumulators, move
cancellation and drag suppression, all to achieve something the compositor does
natively. It also introduces a class of bug that cannot exist here: with pet and
panel as two elements in one container they cannot desync.

Consequences:

- "Panel follows pet" is two elements in one flex container. Free, and
  impossible to break.
- Motion is GPU-composited: smooth, no ticker.
- **The `overlay` window is retired.** It exists to hold `Hud` and nothing else,
  and once the panel rides the pet there is no second job for it. Keeping it would
  mean two HUD surfaces that can disagree (anti-goal §4), plus a topmost,
  92%-opaque 340×156 panel parked in the corner the pet is meant to roam through.
  This is a Rust + config change: `tauri.conf.json` (drop the window), `lib.rs`
  (drop it from `setup`, from the 2-second z-order refresher, and from the
  `windows` vec), `App.tsx` (the label branch collapses), and
  `capabilities/default.json` if it names the label.
- **The window drag affordance goes.** `Hud.tsx` drags via
  `getCurrentWindow().startDragging()`; in a fullscreen stage that would drag the
  coordinate origin out from under the pet and every other element with it.
  Replaced by a better gesture: dragging *the pet* sets its home.
- **Only the primary monitor.** `fit_to_primary_monitor` sizes the assistant
  window to one display, so the pet roams that display only. Accepted for now;
  multi-monitor is a later extension, and the reason is recorded here so it is
  not rediscovered as a bug.
- **Phases 1–6 do not touch interactivity at all.** The pet adds no second writer
  of `ignore_cursor_events`, so the existing single owner —
  `useAssistant.ts`, `setInteractive(open || hasPending)` — keeps working
  untouched. This is deliberate; see §9.

### 8.2 The sprite contract

A pet is a directory:

```
pet/
  pet.json          the manifest
  spritesheet.webp  1536 × 1872 (v1) or 1536 × 2288 (v2)
```

`pet.json`:

```json
{
  "id": "mimo-pet",
  "displayName": "Mimo",
  "spritesheet": "spritesheet.webp",
  "frameWidth": 192,
  "frameHeight": 208,
  "columns": 8,
  "animations": {
    "idle":     { "row": 0, "frames": 6, "loopMs": 5500 },
    "runRight": { "row": 1, "frames": 8, "loopMs": 1060 },
    "runLeft":  { "row": 2, "frames": 8, "loopMs": 1060 },
    "greet":    { "row": 3, "frames": 4, "loopMs": 700,  "iterations": 2 },
    "alert":    { "row": 4, "frames": 5, "loopMs": 840,  "iterations": 2 },
    "slump":    { "row": 5, "frames": 5, "loopMs": 1220, "iterations": 2 },
    "waiting":  { "row": 6, "frames": 6, "loopMs": 1100 },
    "working":  { "row": 7, "frames": 6, "loopMs": 820 },
    "thinking": { "row": 8, "frames": 6, "loopMs": 1030 }
  }
}
```

Note the animation **keys are mimo's vocabulary**, not OpenPets'. A pet author
names their own rows; the code looks up the intention it needs and a missing
intention falls back to `idle`. That fallback is what makes a two-row pet
possible and keeps art swap honest.

**A finite animation — one that declares `iterations` — rests on its last
frame, so its row must *end* on the pose the design wants held.** Three of the
keys above are finite, and exactly one of them is a *steady state*: §10.4 has the
hot pet slump where it is and stay there, so `slump` must hold the slumped pose
rather than recover. The prototype sheet's row 5 is drawn as a *slump and
recover* arc — upright, lowering, deepest slump at frame 4, rising, upright again
at frame 7 — so declaring all eight frames would end the animation on the pose
the arc recovered *to* and stand the pet back up. Five frames ends it on the
deepest slump. This is a rule about the art, not the code, and it is cheapest to
honour when the row is drawn: an author either ends the row on the held pose or
trims `frames` to it. (`greet` and `alert` are also finite, but they are
entrances — the state machine falls through to a different animation the moment
they end, so what they rest on is not visible.)

**Frames are addressed row-major across the grid.** An animation starts at `row`
and continues into the row below whenever it runs past `columns` (8). Every
standard animation is single-row so the rule never fires for them — but the gaze
strip is 16 frames starting at row 9, which is `9:0 … 9:7` then `10:0 … 10:7`.
Without this rule the manifest cannot address the strip at all, and every other
animation's shape would have to change to accommodate one special case.

Gaze is therefore optional and declared only by sheets that have it:

```json
"gaze": { "row": 9, "frames": 16, "loopMs": 0 }
```

**Because the manifest declares its own animations, the v1/v2 distinction
disappears.** A 9-row sheet is simply one that does not declare `gaze`; an 11-row
sheet is one that does. No version field, no branch in the code, and no degraded
path: a three-row pet is a valid pet. The only thing the manifest cannot fix is
that gaze needs art that exists — the v1 sheet in the working tree
(`music-player-buddy/`) has 9 rows and can never gaze (§14).

### 8.3 Rendering

A frame is painted as a **CSS background** on one element: the sheet is the
`background-image`, and the frame is selected by `background-position`. The
manifest **generates the keyframes** — at load, build a `<style>` from the pet's
own animations, one `@keyframes` per animation, stepping the position with
`animation-timing-function: steps(frames)`. Nothing in the CSS or the components
hardcodes a row or a frame count, which is what keeps goal 6 true.

**Chosen over OpenPets' SVG SMIL `<animate>`, for one concrete reason: SMIL is
not CSS animation, so `prefers-reduced-motion` cannot reach it.** With SMIL the
pet would keep looping for reduced-motion users with no way to stop it, while the
thing that actually breaks is roaming (`transition: none !important` makes the
walk teleport instead of disabling it) — the reduced-motion design in §10.5 would
be simultaneously moot and wrong. A CSS player respects the existing global rule
by default and can be opted out of deliberately and locally. It is also
declarative, compositor-friendly, and needs no animation dependency (§6).

Frame display size is the sheet cell scaled down. Their UI uses 144×156
(`192 × 0.75`, `208 × 0.75`) — that 0.75 is their `defaultPetScale`. Start there;
make it a single tunable.

**Flip rules (inherited, §5.1):**

1. Facing is `scaleX(-1)` on the sprite container.
2. When flipped, play the **opposite** directional row
   (`runRight` ↔ `runLeft`), because a flipped row reads backwards.
3. When flipped, the gaze sector index must be mirrored too.

> **As built, rule 2 is not applied, and cannot be.** Both rules at once compose
> only on a sheet whose directional rows *share* a facing, where swapping the row
> compensates for the mirror. The bundled prototype sheet does not: it is drawn
> predominantly facing *left* (`runLeft` and all six pose rows) with only `runRight`
> facing right, so applying rules 1 and 2 together cancels and the pet renders
> facing the same way in both directions. `resolveSprite` in
> `src/features/pet/state.ts` therefore fixes the row per animation and lets
> `facesLeft` drive the mirror alone, **inverted** (`flip = !facesLeft`), because the
> mirror is what turns a left-drawn row to face right. That function's doc comment
> carries the measurements, the reason the anchor is the pose rows rather than the
> run rows, and the one row (`alert`) the convention does not fit and which needs a
> redraw. A replacement sheet drawn facing left throughout keeps this working
> unchanged; a mixed sheet wants each animation's native facing declared in the
> manifest instead of derived. Rule 3 is unaffected — `gaze` is unreachable today.

### 8.4 The manifest is loaded, not fetched

Bundled under `src/assets/pets/<id>/` and imported, so it satisfies
`img-src 'self'`. Runtime download from openpets.dev is **not possible** under
the current CSP and is not attempted.

## 9. Interactivity and click-through

**The pet is not interactive in phases 1–6.** It is seen, not touched. This is a
scope call and it is load-bearing, so here is the reasoning in full.

The obvious design — flip interactivity on while the cursor is over the pet's
opaque pixels (the alpha hit-test, §5.1) — has two costs that are worse than they
first look:

1. **`set_ignore_cursor_events(false)` applies to the whole window, and this
   window covers the primary display.** So for as long as the pet is grabbable,
   *every click anywhere on screen* is swallowed by the webview and never reaches
   the game. On a fullscreen stage there is no cheap per-region alternative:
   OpenPets gets away with it because each pet is its own small window that can be
   shaped to the sprite (`pet-window-shape.ts`), which is exactly the window model
   §5.2 rejects. The window would have to become pet-sized, and then it would have
   to move — back to the 60fps ticker.
2. **Turning interactivity on also focuses the window.** `set_interactive_state`
   calls `focus()` (`show_and_make_key()` on the `NSPanel`), so a hover-driven
   toggle would pull keyboard focus off the game every time the mouse crossed the
   pet. The game would stop responding to keys. That is anti-goal §4 in its purest
   form.

Both are solvable, but neither is a phase-1 concern, and building the pet does
not require solving them. Deferring also preserves the invariant that
`ignore_cursor_events` has **exactly one writer** today (`useAssistant.ts`). Adding
the pet as a second writer, with the tool path writing it again
(`tools.ts`, before every computer-controlling tool), would leave three writers and
no arbitration — opening the prompt bar mid-grab would fight the pet's mode.

When grabbability is built (later, and on purpose), it needs all of:

- a **focus-free** interactivity variant — `set_interactive_state` gains an
  optional `focus: bool`, defaulting to today's behaviour, so that receiving
  clicks and taking focus become separable;
- **single ownership** of the flag — one module decides, the others ask it;
- a **failsafe** against the stuck-interactive state, since a fullscreen window
  left interactive silently eats all input. Revert on window blur, on cursor-poll
  error, and on a heartbeat timeout.

Only then does the alpha mask matter: sample the sheet once at load into a coarse
occupancy bitmap (start at one bit per 4×4 block). The accuracy needed is "did I
click the cat", not pixel perfection.

## 10. The pet state machine

### 10.1 Source of truth

One derived value drives everything, so the pet and panel cannot disagree:

```
tone = worst of:
  toneFor(cpu, WARN_PERCENT, HOT_PERCENT)
  toneFor(memoryPercent, WARN_PERCENT, HOT_PERCENT)
  toneFor(temperature, WARN_CELSIUS, HOT_CELSIUS)   // skipped when null
```

`worst` = `hot` > `warn` > `ok`. The panel already computes each of these
independently in `Hud.tsx`; the pet reads the same aggregate. **They must share
one function.**

### 10.2 Priorities

Highest wins. Assistant activity outranks machine state — if mimo is doing
something, that is the interesting fact.

Some of these conditions are already readable signals; **three are not, and this
table must not pretend otherwise.** They need real state:

`runTool` is a plain async function called inside the mutation function, so "a
tool is executing" is invisible to React — nothing in `store.ts` tracks it. And
`useAskAssistant` declares no `mutationKey`, so only `AssistantBar`'s instance is
live: a second `useAskAssistant()` in a pet component would read `isPending:
false` while a request is genuinely in flight. Sniffing the `bubble` string for
`"Thinking…"` would work and is the wrong foundation — the whole priority ladder
would rest on a display string.

**Decision: add one field to the assistant store** — `activity: "idle" |
"thinking" | "acting" | "error"` — written from `agent.ts` (around the tool loop)
and from `runTool` around `controlsComputer` tools, setting `"error"` on the path
that today returns `{ result: "error: …" }` and is otherwise invisible. `"waiting"`
is deliberately **not** a fourth value: it is `pending !== null`, which already
exists and is already honest. Explicit state beats inference from a display string,
and it keeps the pet out of the assistant's rendering path.

| # | Condition | Signal | Animation |
|---|---|---|---|
| 1 | a tool is executing | **new** `activity === "acting"` | `working` |
| 2 | an answer is being fetched | **new** `activity === "thinking"` | `thinking` |
| 3 | a confirmation is pending | `pending !== null` (`ConfirmAction` is showing) | `waiting` |
| 4 | an answer just landed | `talking === true`, set for `TALK_TEST_DURATION_MS` = 3000 | `greet` (once, then fall through) |
| 5 | the run errored or was stopped | **new** `activity === "error"`, or the bubble `"Stopped"` | `slump` |
| 6 | `tone == hot` | §10.1 | `slump`, and see §10.4 |
| 7 | `tone == warn` | §10.1 | `alert` on the rising edge, else `idle` |
| 8 | travelling to a target | pointer interpolation | `runLeft` / `runRight` |
| 9 | otherwise | — | `idle` |

**Correcting an earlier draft of this table**, which claimed all rows already
existed. They did not, and two were actively wrong:

- `runTool` **catches every error** and returns `{ result: "error: …" }`, so a
  failed click never reaches the mutation's `onError` and never sets a bubble.
  Only network and Ollama failures do. Row 5 therefore needs the store field, not
  a bubble.
- `tools.ts` calls `setInteractive(false)` before a computer-controlling tool —
  it turns interactivity **off** and blurs. §6's list of when interactivity is
  turned on is corrected accordingly; the conclusion there still holds.

### 10.3 Edge-triggered one-shots

States 4, 5 and 7 are **entrances, not steady states**. Crossing a threshold
plays a one-shot (`iterations: 2`) and then falls through to the steady state
below it. This is how nine rows express more than nine situations: the pet
*reacts* to a change and then *settles* into a condition. Without this, a warn
state has no animation to hold and the pet would look stuck mid-jump.

The machine therefore tracks the previous tone to detect the rising edge.

### 10.4 A hot machine makes the pet stop running (my call)

At `tone == hot`, the pet **stops roaming entirely** and slumps where it is. A
machine under sustained thermal load is a machine that should not be running
around, and it gives the animation a meaning beyond decoration — the pet's
behaviour encodes load, not just its pose. This also happens to be the calmest
thing to put on screen when the machine is struggling.

### 10.5 Reduced motion

`globals.css` disables all animation *and* all transitions under
`prefers-reduced-motion`. Applied verbatim to a pet, that rule is self-defeating
in two different ways at once:

- `animation: none !important` makes the pet **completely still**, which reads as
  a frozen overlay, not as a respectful default.
- `transition: none !important` makes roaming **teleport** — the pet snapping
  across the screen is worse for motion sensitivity than the walk it replaced.

Decision: the pet opts out of the global rule — its own stylesheet with higher
specificity, or a scoped re-enable — and then honours reduced motion in its own
terms.

| | Normal | Reduced motion |
|---|---|---|
| Idle / mood loop | Animates | **Keeps animating**, and slower. A still pet is a broken pet. |
| Roaming | Walks | **Disabled.** The pet stays docked at home; mode changes reposition it in one deliberate jump. |
| Panel offset | Rides the pet | Unchanged. |

The global rule stays exactly as it is for everything else: this is a scoped
exception for one element, not a reversal of the project's policy. Because the
renderer is CSS (§8.3), this is reachable at all — a SMIL `<animate>` would have
ignored the user's preference entirely while the roaming broke anyway.

## 11. Phases

Ordered so each phase is usable on its own.

1. **Foundation.** Manifest type + loader + `PetSprite` player + a pet rendered
   at a fixed point in the stage window, idling. Proves the atlas, the timing,
   and the art pipeline.
2. **Locomotion — the pet becomes the pointer.** Replace the `PointerCursor`
   triangle with the sprite. `docked` / `following` / `pinned` become locomotion
   modes; `HOME_POINT` is where it rests; the existing hotkeys (`⌃⌥P` point
   here, `⌃⌥F` follow, `⌃⌥D` home) keep their meaning and now move a pet.
   Walk animation + both flip rules. The `point_at` tool already drives exactly
   this path (`pointAt(point)` → `"pinned"`), so **the model gains a walking pet
   for free the moment the sprite lands** — `point_at` stops being a triangle
   and becomes "walk there".
3. **The panel rides along.** Reparent `Hud`, `Gauge`, `Metric` and `tone.ts`
   into the pet's container at an offset. Panel flips side near a screen edge so
   it never runs offscreen. The `overlay` window is retired here (§8.1), so
   `Hud.tsx`'s `startDragging()` goes with it. **The panel rides only while the
   pet is docked or wandering**: in `following` and `pinned` the pet is at the
   user's pointer, and a stats panel glued to the cursor would sit on top of the
   thing the user is pointing at. In those two modes the panel hides and the pet
   travels alone.
4. **Mood.** Stats → `tone` → state machine, with edge-triggered one-shots and
   the shared tone function from §10.1.
5. **Wander.** Idle roaming: pick a target, walk to it, dwell, repeat; stop
   roaming when hot. **Designed in `2026-10-17-pet-presence-and-wander-design.md`**,
   which answers §13's open question below and extends this phase with the
   presence model (away / resting / hidden), the exit-and-entrance gesture, and
   the bubble's re-anchoring.
6. **Gaze.** v2 sheets only: 10Hz cursor poll → 16-sector quantisation →
   row 9–10 frames, with dead zone, idle reset, and the mirror rule.

Later and deliberately separate, each with its reason recorded:

- **A grabbable pet.** Out of phases 1–6 on purpose. On a fullscreen stage,
  interactivity swallows every click and takes key focus (§9), so it needs the
  focus-free Rust variant, single ownership of the flag, and a stuck-state
  failsafe before it can ship. Not a phase-1 refinement — a feature with its own
  failure modes.
- **The pet as the OS cursor** (hiding the real cursor and drawing the pet at the
  pointer position — related to the existing `⌃⌥H` toggle, but a different feature
  with its own risks).
- **Bubbles anchored to the pet** rather than screen-centre.
- **Multi-monitor roaming** (§8.1).

## 12. Risks and open questions

| Risk | Note |
|---|---|
| Fullscreen transparent window cost | An always-composited fullscreen layer already exists and is always animating the pointer. Measure before assuming the pet is affordable. |
| **Click swallowing + focus stealing** | The severe one. `set_ignore_cursor_events(false)` applies to the whole fullscreen window, so while the pet is grabbable *every* click on screen is eaten and never reaches the game; and `set_interactive(true)` also focuses the panel. This is why grabbability is deferred out of phases 1–6 (§9), not merely a risk to mitigate. |
| `prefers-reduced-motion` | §10.5 — the global rule would freeze the pet *and* make roaming teleport. Needs the scoped opt-out, or the pet is broken for those users in two ways. |
| Primary-monitor only | Accepted in §8.1; recorded so it is not reported as a bug. |
| Temperature `null` | Some sensors are unreadable; temperature must drop out of the tone aggregate, not read as 0. |
| Art swap with a partial sheet | The fallback-to-`idle` rule (§8.2) must actually be implemented and tested, or the "author your own pet" goal fails on the first custom pet. |
| Alpha mask resolution | Only matters once grabbability exists (§9). Coarse is fine — one bit per 4×4 block. |
| **Three writers of `ignore_cursor_events`** | Today there is one (`useAssistant.ts`). The tool path already writes it too (`tools.ts:425`, turning it *off* before a computer-controlling tool), and a grabbable pet would be a third. §9 defers the pet out of that argument entirely; if grabbability is built later it must be the single owner, with the others asking it. |

**Pet size — settled as my call (was the open question).** The cell is 192×208
and OpenPets' own UI renders it at 144×156 — exactly 0.75, which is also their
`defaultPetScale`. Start there: render the pet at **0.75 (144×156)** so the art
reads at the size it was drawn for, and bring the panel down to roughly two-thirds
of its current size so the pair reads as one creature-sized object rather than a
pet standing next to a billboard. Both live in a single `petScale` token. Expect
to tune it in phase 1, and again once you author your own art — this is a taste
call with a one-line knob, so it is not worth blocking on.

## 13. Left to the builder

**Four of these are answered by `2026-10-17-pet-presence-and-wander-design.md`**
— the wander algorithm, the walk duration, the bubble anchoring, and whether
the pet hides when the assistant window is hidden — and the list is kept as
written so it stays readable as the state of this document when it was approved.

- Exact wander algorithm (target selection, dwell distribution, walk speed).
- Easing and duration for the walk-to-target interpolation.
- Whether the panel trails with a lag or is rigidly attached — the current
  reading of "auto move along with the pet" is **rigid**, but this is a taste
  call worth trying both ways. (Still open: the 17th's document keeps it rigid
  and does not re-litigate it.)
- Bubble anchoring geometry once the pet moves.
- Whether the pet hides when the assistant window is hidden. (Answered: no. The
  pet is the pointer, and it hides only on the user's `⌃⌥H`, or automatically
  while the user is active.)
- Testing approach for the player and the state machine.

## 14. Licensing

The pet **code** in `OpenPetsHQ/openpets` is MIT. The default pet spritesheet
shipped in that repository (`apps/desktop/assets/default-pet-spritesheet.webp`,
v2, 1536 × 2288, verified) is covered by that licence and is the asset to
prototype against — it is the only one that is both MIT and v2 (gaze-capable).

Pets served from `openpets.dev/pets/…` (for example `shadow-kit`,
`paper-plane-pal`) are separate submissions to their catalog with their own
provenance; the site carries a takedown contact rather than a per-pet licence.
**Those are for local experimentation only and must not ship in mimo.** The
user's plan — prototype on OpenPets art, then author their own — is unaffected,
provided the shipped pet is their own work.

One asset is already in the working tree and belongs to the second category:
`music-player-buddy/` (untracked, next to a catalog-format `pet.json`) was pulled
during exploration. It is a 1536 × 1872 **v1** sheet with no gaze rows, so it is
useful for exactly two things — confirming the atlas geometry, and serving as the
manifest's first **test case**: a 9-row pet that must load, animate, walk, and
fall back correctly while being structurally unable to gaze. It must not ship.
