# Pet Presence, Wander and Bubble Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the sprite pet roam while the user is away, get out of the way (and vanish off the nearest edge) while the user is working, run off the edge and stay gone when `⌃⌥H` latches it hidden, and carry a speech bubble that never covers its face — a claim this document does not make absolute: the spec's §14 records the one band in which it can, with its arithmetic, and §14 is the pointer to read with that clause.

**Architecture:** One pure module decides *where* the pet should be (`presence.ts`: a ranked policy, target generation, leg durations, the panel's side), and thin hooks turn that into motion: `useLegs` (a walk is a *leg* with a duration, not a render flag), `useWander` (dwell between legs), `usePetVisibility` (the exit/entrance phase machine), `useInputIdle` (a 1Hz poll of a new Rust command). All motion stays CSS transitions on the existing rig — the native window never moves, and the pet leaves the window by walking to an out-of-range target with the rig's clamp lifted, which is why the exit needs no second animation system. Assistant activity, the reduced-motion preference and a hot machine each override the away rule; the ladder in `state.ts` still decides *what the pet plays*, presence decides *where it is*.

**Tech Stack:** Tauri 2, React 19, TypeScript, zustand, TanStack Query, Tailwind v4, Vitest (node environment), Rust (`enigo`/`sysinfo` already present; the idle call needs no new dependency on macOS and two feature flags on Windows).

**Spec:** `docs/superpowers/specs/2026-10-17-pet-presence-and-wander-design.md` (the increment) and `docs/superpowers/specs/2026-10-16-sprite-pet-overlay-design.md` (the base spec it extends; §8.3, §9, §10.4, §10.5 and §11 phase 5 are load-bearing here).

**Scope:** the whole increment. Nothing here revisits phases 1–3 except where this plan must change what they built: `resolveLocomotion`'s `travelling`/`facesLeft` outputs (Task 4) and the bubble's render site (Task 7).

## Global Constraints

- **No new frontend dependency.** No animation library, no idle library. The idle signal is one command in the existing Rust crate (spec §4.2).
- **`pnpm` is the authoritative installer.** `pnpm test`, `pnpm exec tsc --noEmit`, `cargo check`. Never `npm install` — it writes an npm-flavoured `node_modules` beside pnpm's.
- **No task runs the app.** `pnpm tauri dev` compiles Rust, opens a GUI window and blocks, and no reviewer can judge whether a pet *looks* right. Automated evidence per task is `pnpm test` + `pnpm exec tsc --noEmit`; Task 3 adds `cargo check`. Every "a human should verify" step is copied verbatim into the checklist Task 8 writes.
- **`prefers-reduced-motion`:** the pet keeps animating (`globals.css:122` exempts `.pet-sprite`) but **never walks** — no legs, no wander, no exit run; it jumps (§7.4).
- **The latch has exactly one owner:** `cursorVisible` in the assistant store. The automatic away behaviour must never write it (spec §6.2).
- **One speed, not one duration:** `PET_SPEED_PX_PER_S = 320`, floors and ceilings `MIN_LEG_MS = 120` / `MAX_LEG_MS = 4000` (spec §5.2).
- **Values fixed by the spec, not to be re-chosen:** `AWAY_AFTER_S = 15`, `EXPLICIT_HOLD_S = 10`, `IDLE_POLL_MS = 1000`, `PANEL_FLIP_X = 600`, `WANDER_Y = {min: 300, max: 980}`, `MIN_LEG_GRID = 150`, `DWELL_MIN_MS = 2000`, `DWELL_MAX_MS = 6000`, `EDGE_SPLIT_X = 500`.
- **Grid coordinates** are `0–1000` per axis. The exit/entrance legs are the **only** coordinates allowed outside that range (spec §6.2).
- **`window.innerWidth` is read at the moment a leg or target is computed**, not passed down as a prop. The window is sized to the primary monitor and `resizable: false`, so it is stable; a resize is picked up by the next leg.
- **Primary monitor only** (base spec §8.1). Art, licensing and the manifest are untouched.
- **No new hotkey.** `⌃⌥H` stays the control; there is no UI surface to add one to (spec §1).
- **Commits:** one per task, at the end, in the task's final step.

## Review Focus

Five input classes the spec implies but no task's tests would otherwise cover. Each line names the behaviour a reasonable person expects; the test that pins it is in the task named.

1. **A window narrower than the pet** — `window.innerWidth` below `PET_WIDTH` (or a future `PET_SCALE` that makes it so). The safe box inverts (min > max), and a wander target drawn from it must still be a usable in-range point, never a `NaN` in a CSS custom property or a target the clamp cannot resolve. *(test: Task 1, `safeBoxX`)*
2. **An idle reading that is unknown rather than zero** — no OS implementation, or the first second after launch before the query resolves. Unknown must park the pet; reading it as "away" roams the pet around a working user, which is the spec's anti-goal number one. *(test: Task 1, `resolvePresence`; the hook half — `undefined` → `null` — is types plus checklist item 3, because hooks are unverifiable in this suite)*
3. **An explicit gesture arriving while the assistant is busy or the pet is latched off** — the hold row must not resurrect a latched-hidden pet, and must not be reordered by a later refactor. *(test: Task 1, `resolvePresence`)*
4. **A cancel mid-leg** — the tone goes hot, or a confirmation arrives, while the pet is walking. It must stop where it stands rather than keep gliding with a pose on, and the *next* leg must start from the truth. `measure()` returning `null` (unmounted, or no layout) must not throw or write a `NaN`. *(tests: Task 1 pins the direction decision that survives a cancel, `facingFor`; Task 5's `freezesLegOnLeave` pins which presences cancel at all — its row-6 case is this line's hot tone, and its row-7 case is the `⌃⌥D` that must not cancel. The freeze itself is a DOM read and a timer, which this suite cannot run: Task 4 states plainly that it has no automated test, and checklist item 9 exercises it)*
5. **A leg shorter than the floor** — a pointer sample two grid units from the last one, or a wander target that lands on the pet. It must not produce a zero-duration transition (a snap) or a division by zero, and it must not flip the mirror. *(test: Task 1, `legDurationMs` and `facingFor`)*

---

### Task 1: `presence.ts` — the policy, pure and tested

The whole decision surface of this increment, with no React and no DOM, so `pnpm test` can cover it. Every other task consumes these names.

**Files:**
- Create: `src/features/pet/presence.ts`
- Test: `src/features/pet/presence.test.ts`

**Interfaces:**
- Consumes: `GridPoint` from `../../lib/schemas`; `Tone` from `../hud/tone`; `CursorMode` from `../assistant/store`; `GRID_MAX`, `TRAVEL_EPSILON` from `./locomotion`.
- Produces (all exported from `presence.ts`):
  - `type Presence = "hidden" | "parked" | "halted" | "aside" | "roaming"`
  - `type Side = "left" | "right"`
  - `type PresenceInput = { cursorVisible: boolean; mode: CursorMode; busy: boolean; tone: Tone; reducedMotion: boolean; idleSeconds: number | null; explicitRequestMsAgo: number | null }`
  - `resolvePresence(input: PresenceInput): Presence`
  - `exitSide(x: number): Side`
  - `safeBoxX(windowWidth: number, halfWidthPx: number): { min: number; max: number }`
  - `wanderTarget(from: GridPoint, args: { windowWidth: number; halfWidthPx: number; random: () => number }): GridPoint`
  - `exitPoint(side: Side, from: GridPoint, args: { windowWidth: number; halfWidthPx: number }): GridPoint`
  - `legDurationMs(from: GridPoint, to: GridPoint, windowWidth: number): number`
  - `facingFor(from: GridPoint, to: GridPoint, previous: boolean): boolean`
  - `resolvePanelSide(renderedX: number, travelling: boolean, previousSide: boolean): boolean`
  - constants: `AWAY_AFTER_S`, `EXPLICIT_HOLD_S`, `IDLE_POLL_MS`, `PET_SPEED_PX_PER_S`, `MIN_LEG_MS`, `MAX_LEG_MS`, `PANEL_FLIP_X`, `WANDER_Y`, `MIN_LEG_GRID`, `DWELL_MIN_MS`, `DWELL_MAX_MS`, `EDGE_SPLIT_X`, `EXIT_SLACK_PX = 24`

- [ ] **Step 1: Write the failing test**

`src/features/pet/presence.test.ts`, in the existing suite's style (`describe`/`it`/`expect`, one behaviour per `it`). The exact rows, thresholds and constants are the spec's §4 table and §7 — do not invent values.

```ts
import { describe, expect, it } from "vitest";
import { GRID_MAX, TRAVEL_EPSILON } from "./locomotion";
import { HOME_POINT } from "../assistant/store";
import {
  AWAY_AFTER_S, EXPLICIT_HOLD_S, EXIT_SLACK_PX, MAX_LEG_MS, MIN_LEG_GRID,
  MIN_LEG_MS, PANEL_FLIP_X, PET_SPEED_PX_PER_S, WANDER_Y, exitPoint, exitSide, facingFor,
  legDurationMs, resolvePanelSide, resolvePresence, safeBoxX, wanderTarget,
} from "./presence";

const active = {                // the baseline every case varies one field of
  cursorVisible: true, mode: "docked" as const, busy: false, tone: "ok" as const,
  reducedMotion: false, idleSeconds: 0, explicitRequestMsAgo: null,
};

describe("resolvePresence", () => { /* one `it` per row of the spec's §4 table */ });
describe("exitSide", () => { /* EDGE_SPLIT_X */ });
describe("safeBoxX", () => { /* incl. a window narrower than the pet */ });
describe("wanderTarget", () => { /* box bounds, y band, MIN_LEG_GRID, injected random */ });
describe("exitPoint", () => { /* fully outside 0..GRID_MAX */ });
describe("legDurationMs", () => { /* proportional, floors, ceilings, zero distance */ });
describe("facingFor", () => { /* dead band */ });
describe("resolvePanelSide", () => { /* holds while travelling */ });
```

Assertions to include, exactly:

- `resolvePresence` — one case per row of the §4 table, plus:
  - latched off wins over everything: `resolvePresence({ ...active, cursorVisible: false, busy: true, tone: "hot", idleSeconds: 999 })` is `"hidden"`.
  - **unknown is not away** (`Review Focus 2`): `{ ...active, idleSeconds: null }` is `"parked"`, and `{ ...active, idleSeconds: null, idleSeconds`→away-ish`}` must not be `"roaming"` by any route — assert the `null` case is `"parked"` and, separately, that a platform reporting `null` while the assistant is idle is still `"parked"`.
  - **a fresh gesture outranks away but not the latch** (`Review Focus 3`): `{ ...active, explicitRequestMsAgo: 0 }` is `"parked"`; `{ ...active, cursorVisible: false, explicitRequestMsAgo: 0 }` is `"hidden"`.
  - a stale gesture does not: `{ ...active, explicitRequestMsAgo: EXPLICIT_HOLD_S * 1000 + 1 }` is `"aside"`.
  - the threshold is exclusive: `{ ...active, idleSeconds: AWAY_AFTER_S - 0.001 }` is `"aside"`, `{ ...active, idleSeconds: AWAY_AFTER_S }` is `"roaming"`.
  - hot outranks away: `{ ...active, tone: "hot" }` is `"halted"` (and with `busy: true` it is `"parked"` — busy outranks hot).
- `safeBoxX(1280, 72)` is `{ min: 56.25, max: 943.75 }`; `safeBoxX(120, 72)` (**`Review Focus 1`**) returns a box that is not inverted — assert `min <= max` and that both are inside `0..GRID_MAX`.
- `wanderTarget` with a stub `random` returning `0` lands on the box's minimum x and `WANDER_Y.min`; with `1` it lands on the maxima; every target's `y` is inside `WANDER_Y`; **a target closer than `MIN_LEG_GRID` is resampled exactly once** (feed a `random` that returns a near point then a far one, assert you get the far one; then a `random` that returns a near point twice, assert you get the near one rather than a loop).
- `exitPoint("left", HOME_POINT, { windowWidth: 1280, halfWidthPx: 72 })` has `x` at or below `-(halfWidthPx + EXIT_SLACK_PX)` in grid units, and `exitPoint("right", …)` symmetric; both keep `from.y` unchanged — assert the `y` of a point with a non-default `y` comes back untouched.
- `legDurationMs` — a leg of `PET_SPEED_PX_PER_S` px is 1000ms on any window width; a zero-length leg is `MIN_LEG_MS`; a full-width leg on a 1280px window is `MAX_LEG_MS`; a **two-grid-unit** leg (**`Review Focus 5`**) is `MIN_LEG_MS` and finite.
- `facingFor` — flips on a reversal, holds on a delta inside `TRAVEL_EPSILON` (`Review Focus 5`).
- `resolvePanelSide(700, false, false)` is `true`; `resolvePanelSide(200, false, true)` is `false`; `resolvePanelSide(200, true, true)` is `true` (held while travelling); the threshold is `PANEL_FLIP_X`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/features/pet/presence.test.ts`
Expected: FAIL — `Failed to resolve import "./presence"`.

- [ ] **Step 3: Implement `src/features/pet/presence.ts`**

Every function above, with the spec's values as exported constants. Notes that decide the shape:

- `resolvePresence` is a straight read of the §4 table in order, first match wins. Write the row order as the table has it, and put the comment the spec's §11 risk table asks for at the explicit-gesture row: it looks removable and is not.
- `safeBoxX` must not invert on a narrow window: build it so `min` and `max` are ordered and clamped to `0..GRID_MAX` whatever the inputs are (the rig's own `clamp()` resolves rather than failing, and this must match).
- `legDurationMs` measures distance in CSS pixels as `|to.x - from.x| / GRID_MAX * windowWidth`, then `distance / PET_SPEED_PX_PER_S * 1000`, clamped to `[MIN_LEG_MS, MAX_LEG_MS]`. Guard the zero-distance case explicitly.
- `wanderTarget` draws `x` from `safeBoxX`, `y` from `WANDER_Y`, and resamples **once** if the target is within `MIN_LEG_GRID` of `from`.
- `exitPoint` converts "half the pet plus slack, in px" into grid units and returns it negated (left) or as `GRID_MAX +` it (right), carrying `from.y` through unchanged — the pet leaves sideways, so the height is the caller's.
- `facingFor` returns `previous` unless `to.x - from.x` exceeds `TRAVEL_EPSILON` in magnitude, in which case it returns `to.x < from.x`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test -- src/features/pet/presence.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the whole suite and the type checker**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: every existing test still passes (81 today), no type errors. Nothing imports `presence.ts` yet, so the only new noise would be an unused-import error — `tsc` does not flag unused *exports*, so this task adds none.

- [ ] **Step 6: Commit**

```bash
git add src/features/pet/presence.ts src/features/pet/presence.test.ts
git commit -m "feat: the pet's presence policy, targets and leg durations"
```

---

### Task 2: The store learns *when* the user last asked for the pet

The spec's §4.1 fix: a hotkey is hardware input, so without a stamped gesture the summon key is a no-op. One field, written by every action that shows the pet.

**Files:**
- Modify: `src/features/assistant/store.ts` (state type, initial state, and the actions that write `cursorVisible`)
- Test: `src/features/assistant/store.test.ts` (append a `describe`)

**Interfaces:**
- Consumes: nothing new.
- Produces: `requestedAt: number | null` on `AssistantState`, set to `Date.now()` by **every action in the store that turns `cursorVisible` on** — `grep -n "cursorVisible: true" src/features/assistant/store.ts` is the authority, not this list, because a missed site is a silent no-op hotkey; today that is `toggleCursorVisible`, `pointAt`, `dock` and `toggleFollowMouse`. `getInitialState().requestedAt` is `null`. No new action; no other field changes meaning.

- [ ] **Step 1: Write the failing test**

Append to `src/features/assistant/store.test.ts`, in the file's existing style (it uses `useAssistantStore.getInitialState()` for defaults and `setState` in `beforeEach`):

- `it("defaults to no request")` — `getInitialState().requestedAt` is `null`.
- `it("stamps a request when the pet is summoned")` — `toggleCursorVisible()` sets `requestedAt` to a number, and a second call does not move it backwards (assert `>=` the first value; do not assert equality of two `Date.now()` calls).
- one `it` per remaining action whose new state has `cursorVisible` true (`pointAt`, `dock`, `toggleFollowMouse`, plus anything your grep finds), each asserting `requestedAt` is a number afterwards. A table-driven loop over action names is fine and preferred.
- `it("does not stamp on an action that leaves the pet hidden")` — pick one from your grep's *non*-matches and assert a previously set `requestedAt` is unchanged by it.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/features/assistant/store.test.ts`
Expected: FAIL — `expected null to be a number` (or similar).

- [ ] **Step 3: Implement in `src/features/assistant/store.ts`**

Add `requestedAt: number | null` to the type and `null` to the initial state, then write `requestedAt: Date.now()` in the returned object of each action listed above. `setPointer` stamps only on the non-null branch. Add one comment at `requestedAt`'s declaration saying what it is for and pointing at the spec, because a field that only a hotkey writes is otherwise indistinguishable from a leftover.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test -- src/features/assistant/store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/assistant/store.ts src/features/assistant/store.test.ts
git commit -m "feat: stamp every gesture that asks for the pet"
```

---

### Task 3: The idle signal — one Rust command, one wrapper, one poll

**Files:**
- Create: `src-tauri/src/idle.rs`
- Modify: `src-tauri/src/lib.rs` (the `mod` list and `invoke_handler`)
- Modify: `src-tauri/Cargo.toml` (the `[target.'cfg(windows)'.dependencies]` block only)
- Modify: `src/lib/tauri.ts` (add one wrapper)
- Create: `src/features/pet/useInputIdle.ts`

**Interfaces:**
- Consumes: `IDLE_POLL_MS` from `./presence` (Task 1); the query pattern in `useAssistant.ts:20-29`.
- Produces: Rust `input_idle_seconds() -> Option<f64>`; `fetchInputIdleSeconds(): Promise<number | null>`; `useInputIdleSeconds(enabled: boolean): number | null`.

- [ ] **Step 1: Implement the Rust command**

`src-tauri/src/idle.rs`, with the signature and the platform split the spec's §4.2 fixes:

- `#[tauri::command] pub fn input_idle_seconds() -> Option<f64>`
- macOS (`#[cfg(target_os = "macos")]`): an `extern "C"` block declaring
  `fn CGEventSourceSecondsSinceLastEventType(state_id: u32, event_type: u32) -> f64;`
  linked with `#[link(name = "CoreGraphics", kind = "framework")]`, called with
  `(0, 0xFFFF_FFFF)`. Return `Some(seconds)`; `None` only if the value is not finite.
- Windows (`#[cfg(target_os = "windows")]`): `GetLastInputInfo` with
  `LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 }`, then
  `GetTickCount().wrapping_sub(dwTime)` as milliseconds. Use
  `saturating_sub` on the millisecond difference — `dwTime` is not guaranteed
  monotonic — and return `Some(ms as f64 / 1000.0)`.
- Every other platform: `None`.
- The file's doc comment must say what the number is, that `None` means "cannot
  be read, treat the user as active", and that **all thresholds live in
  TypeScript** (`presence.ts`), because that is the reason the command returns a
  raw number instead of a boolean.

Register it in `src-tauri/src/lib.rs`: `mod idle;` beside the other `mod` lines, and `idle::input_idle_seconds` in `invoke_handler`.

Add to the Windows dependency block: `"Win32_UI_Input_KeyboardAndMouse"` and `"Win32_System_SystemInformation"` to the existing feature list. Nothing changes on macOS.

- [ ] **Step 2: Verify it compiles**

Run: `cargo check --manifest-path src-tauri/Cargo.toml`
Expected: no errors. (`cargo check` is the whole automated evidence for the Rust half: the command reads an OS counter and no test can pin a value it does not control. On a platform other than macOS or Windows this compiles to the `None` arm and must still be warning-free.)

- [ ] **Step 3: Add the TypeScript wrapper**

In `src/lib/tauri.ts`, beside `fetchCursorPosition`:

```ts
export async function fetchInputIdleSeconds(): Promise<number | null> {
  return z.number().nullable().parse(await invoke("input_idle_seconds"));
}
```

Follow the file's existing convention rather than this snippet's letter: if `tauri.ts` imports schemas by name from `./schemas` instead of importing `z` itself, add `export const idleSecondsSchema = z.number().nullable()` there and use it here. Do not add a second zod import style to one file.

- [ ] **Step 4: Add the hook**

`src/features/pet/useInputIdle.ts`:

```ts
export function useInputIdleSeconds(enabled: boolean): number | null
```

A `useQuery` on `["input-idle"]` calling `fetchInputIdleSeconds`, with
`enabled`, `refetchInterval: enabled ? IDLE_POLL_MS : false`,
`refetchIntervalInBackground: true`, `staleTime: 0` — the same five settings as
`useCursorPosition`, and for the same reason: the stage window is unfocused by
design, so a background-throttled timer would report a stale idle time.

**It must return `null` for `undefined`** — that is the hook's one job beyond the
query, and it is what stops a launch's first second from reading as "away"
(`Review Focus 2`). Put a comment saying so, naming `presence.ts`'s row 2.

- [ ] **Step 5: Verify types and tests**

Run: `pnpm exec tsc --noEmit && pnpm test`
Expected: PASS. The hook has no unit test: this suite is `environment: "node"` with no renderer and no `@testing-library/react`, so a React Query hook cannot be exercised here. Its evidence is the type checker plus checklist item 5 in Task 8 — say that in the commit body rather than implying coverage.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/idle.rs src-tauri/src/lib.rs src-tauri/Cargo.toml src/lib/tauri.ts src/features/pet/useInputIdle.ts
git commit -m "feat: read how long the user has been idle, from the OS"
```

---

### Task 4: `useLegs` — a walk that lasts as long as it looks like it lasts

Replaces the derivation that makes `travelling` true for one render per target change (spec §5.1). This is the refactor the feature pays for, and it also changes following (§5.3).

**Files:**
- Create: `src/features/pet/useLegs.ts`
- Modify: `src/features/pet/locomotion.ts` (drop `travelling`/`facesLeft` from the return type and `previous` from the args)
- Modify: `src/features/pet/locomotion.test.ts` (delete the cases that pin the removed outputs; keep the clamp cases)
- Modify: `src/features/pet/Pet.tsx` (use `useLegs`; the rig's transition becomes `--leg`-driven instead of `duration-500`)

**Interfaces:**
- Consumes: `legDurationMs`, `facingFor` from `./presence` (Task 1).
- Produces:
  - `resolveLocomotion(args: { mode: CursorMode; pointer: GridPoint | null; liveCursor: GridPoint | null; home?: GridPoint }): { target: GridPoint }` — the `Locomotion` type loses `travelling` and `facesLeft`, and the function loses `previous` (nothing else read it; the resolution and clamping stay exactly as they are). **Keep the existing optional `home?: GridPoint`** — it is already in the signature and is not this task's to remove. `clampPoint`, `clampAxis`, `GRID_MAX` and `TRAVEL_EPSILON` keep their current exports (the last two are imported by `presence.ts`).
  - `useLegs(target: GridPoint, opts: { reducedMotion: boolean; measure: () => GridPoint | null }): { travelling: boolean; durationMs: number; facesLeft: boolean; target: GridPoint; cancel: () => void }`
  - `measure` is Pet's own function (§Task 4 step 3) returning the rig's current anchor in grid units, or `null`.

- [ ] **Step 1: Write the failing test**

`locomotion.test.ts` changes rather than grows, so the "failing" evidence here is the type checker and the deletions. Edit the file:

- Delete every case asserting `travelling` or `facesLeft` (the clamp cases, the `+Infinity` case and the home fallback stay).
- Change each expected object to `{ target: … }` only.

Then add one new case to the *pure* module that the legs hook needs — `facingFor` already covers it in `presence.test.ts` (Task 1), so this task adds no new pure test. State that explicitly in the commit body: the new logic is a timer and a DOM read, neither of which this suite can see.

- [ ] **Step 2: Run `tsc` to see it fail**

Run: `pnpm exec tsc --noEmit`
Expected: FAIL — `Property 'travelling' does not exist on type '{ target: GridPoint }'` at `Pet.tsx:46`, and the same for `facesLeft`.

- [ ] **Step 3: Implement `locomotion.ts`'s simplification and `useLegs.ts`**

`locomotion.ts`: keep `resolveLocomotion`'s resolution and clamping exactly as they are, drop `previous` from its signature and the two fields from its return.

`useLegs.ts`:

- State: `travelling` (boolean), `durationMs` (number), `facesLeft` (boolean), `frozen: GridPoint | null`, and refs for the previous target, the previous facing and the pending timeout.
- On each render where `target` differs from the previous target: clear the pending timeout; `from = previousTarget`; `durationMs = legDurationMs(from, target, window.innerWidth)`; `facesLeft = facingFor(from, target, previousFacing)`; `travelling = true` unless `reducedMotion`; clear `frozen`; arm a timeout of `durationMs` (no timer when `reducedMotion`) that sets `travelling = false`.
- `reducedMotion`: `durationMs` is `0` and `travelling` stays `false` — the pet jumps, which is the spec's §7.4 and also what `globals.css:119`'s `transition: none !important` already enforces. `facesLeft` is still computed.
- `cancel()`: `const p = measure(); if (!p) return;` then set `frozen = p`, `travelling = false`, and re-anchor the previous target to `p` so the next leg measures from the truth (spec §4.4). **A `null` from `measure` is a no-op, not a throw** (`Review Focus 4`).
- Return `target: frozen ?? target`. Clear the timeout on unmount.

In `Pet.tsx`:
- Replace the `previous` ref and the `resolveLocomotion({ …, previous })` call with `const legs = useLegs(target, { reducedMotion, measure })`.
- The rig's `className` loses `duration-500` and gains `style.transitionDuration = \`${legs.durationMs}ms\``. Keep `transition-[top,left] ease-out`; the easing stays a taste call for the human (spec §10).
- Pass `legs.facesLeft` to `resolveSprite` where `facesLeft` was, and `legs.travelling` wherever the pose ladder is called — the ladder's walking rung (base spec §10.2 row 8) must keep receiving it, now from a value that lasts as long as the walk does.
- Add `ref={rigRef}` to the rig and write `measure` as: read `getBoundingClientRect()`, return `x` as the box's horizontal centre and `y` as its bottom, converted from px to grid by `window.innerWidth`/`window.innerHeight`. Comment that the rig anchors bottom-centre, so those are the two coordinates the hook needs.
- Keep the existing `previousTone` ref and the `spent` effect untouched.

- [ ] **Step 4: Verify**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS. `locomotion.test.ts` is smaller; the total is no longer 81 and the drop is the deleted `travelling`/`facesLeft` cases — say the new count in the commit body so nobody reads it as lost coverage.

- [ ] **Step 5: Commit**

```bash
git add src/features/pet/locomotion.ts src/features/pet/locomotion.test.ts src/features/pet/useLegs.ts src/features/pet/Pet.tsx
git commit -m "refactor: a walk is a leg with a duration, not a render flag"
```

---

### Task 5: `useWander` — targets and dwell

**Files:**
- Create: `src/features/pet/useWander.ts`
- Modify: `src/features/pet/presence.ts` (add `freezesLegOnLeave`)
- Modify: `src/features/pet/presence.test.ts` (the cases for it)
- Modify: `src/features/pet/Pet.tsx` (draw a target while roaming; use it as the leg target)
- Modify: `src/features/pet/Pet.tsx` (cancel a leg when presence leaves roaming)

**Interfaces:**
- Consumes: `wanderTarget`, `legDurationMs`, `DWELL_MIN_MS`, `DWELL_MAX_MS`, `freezesLegOnLeave` from `./presence`; `HOME_POINT` from `../assistant/store`.
- Produces:
  - `useWander(active: boolean, opts: { halfWidthPx: number; random?: () => number }): GridPoint | null`
  - `freezesLegOnLeave(input: PresenceInput): boolean` in `./presence` (Step 1–2)

- [ ] **Step 1: Write the failing test for `freezesLegOnLeave` in `presence.test.ts`**

§4.4's cancel rule cannot be expressed on a `Presence` value: `parked` is four different rows of §4's table (2, 3, 4 and 7), and only some of them stop the pet where it stands. So the rule is a second pure function over **the same input object** `resolvePresence` takes, living beside it:

```ts
export function freezesLegOnLeave(input: PresenceInput): boolean
```

It answers one question — when presence leaves `roaming`, is there a leg that must be cancelled? — and the answer is §4.4's rows plus §4.3's hot case, and nothing else:

| §4 row | presence | cancels | why |
|---|---|---|---|
| 1 `!cursorVisible` | `hidden` | **no** | §6.1: the exit run is this row's own gesture — cancelling it freezes the pet mid-screen |
| 2 `idleSeconds === null` | `parked` | no | the pet is going home and is not gliding |
| 3 `mode !== "docked"` | `parked` | **yes** | §4.4: the pointer replaces the wander target, and the new leg must start from where the pet actually is |
| 4 `busy` | `parked` | **yes** | §4.4's own case: the pose and the motion must agree |
| 5 `reducedMotion` | `parked` | no | it never walks (§7.4), so no leg can be in flight |
| 6 `tone === "hot"` | `halted` | **yes** | §4.3 / §10.4: stop where you stand and slump — `Review Focus 4` |
| 7 explicit gesture within `EXPLICIT_HOLD_S` | `parked` | **no** | §7.5: `⌃⌥D` is "come here now" — the pet must walk home, not freeze |
| 8 `idleSeconds < AWAY_AFTER_S` | `aside` | **no** | §6.1: same as row 1, the exit run owns this leg |
| 9 otherwise | `roaming` | no | there is no leave |

Write one case per row, in that order, using the same helpers the existing `resolvePresence` cases use:

- rows 1, 2, 5, 7, 8, 9 → `false`; rows 3, 4, 6 → `true`.
- a row 7 hold **and** row 4 `busy` both present → `true` (row 4 is above row 7; §4's table is precedence, not a list of alternatives).
- row 3 **and** row 6 both present → `true`, pinning that the predicate is read in ladder order rather than as "any matching row".

Run: `pnpm exec vitest run src/features/pet/presence.test.ts`
Expected: FAIL — `freezesLegOnLeave` is not exported.

- [ ] **Step 2: Implement `freezesLegOnLeave` in `presence.ts`**

Put it directly after `resolvePresence` and walk §4's rows in the same order, returning at the first match, so the two functions cannot drift apart. Return `false` for rows 8 and 9 — the away rule and wandering own their own legs. Doc-comment the four "no" rows that look wrong at a glance (1, 2, 5, 7), each naming the section that explains it; a reader will otherwise "fix" row 7 into a cancel and break `⌃⌥D`. **The function answers a question about a transition; the caller owns the gate.**

Run: `pnpm exec vitest run src/features/pet/presence.test.ts`
Expected: PASS.

- [ ] **Step 3: Implement the hook — `useWander.ts`**

- `active` false → clear both timers and return `null`.
- On `active` turning true → draw immediately (`wanderTarget(from = HOME_POINT, …)`) so the pet walks *in* on arrival rather than standing at home first.
- After a dwell, draw the next target from the previous one, and start the next dwell.
- The dwell length is `legDurationMs(previous, next, window.innerWidth) + dwellRandom`, where `dwellRandom` is uniform over `[DWELL_MIN_MS, DWELL_MAX_MS]`. **The hook calls the pure `legDurationMs` itself** rather than taking `travelling` from `useLegs`: feeding `useLegs`' output back into `useWander` would make the two hooks mutually dependent, and the duplication is one call to a tested function. Put that sentence in a comment, or the next reader will "fix" it into a cycle.
- `random` is injectable and defaults to `Math.random`, so a future test can drive it.
- Clear both timers on unmount.

- [ ] **Step 4: Wire it into `Pet.tsx`**

- `const presence = resolvePresence({ … })` — the first call site of Task 1's policy. Build the input **once as one object** (`const presenceInput: PresenceInput = { … }`) and pass it to both `resolvePresence` and `freezesLegOnLeave`: two calls to two functions reading two differently-built inputs is how the ladder and the cancel rule drift apart. `busy` is the pose ladder's own "not idle" condition (base spec §10.2): if `Pet.tsx` already computes it as one expression, name it `const busy = …` and pass it; if the three inputs are spread across the ladder call, extract them into that one local rather than duplicating the condition. `idleSeconds` comes from `useInputIdleSeconds(true)`; `explicitRequestMsAgo` is `requestedAt === null ? null : Date.now() - requestedAt`.
- `const wander = useWander(presence === "roaming", { halfWidthPx: PET_WIDTH / 2 })`.
- The leg target becomes, in this order (and this order is the spec's §4.3 and §6.2, so do not re-derive it):
  - `"halted"` → **the target it already had** (§4.3: a hot machine stops the pet where it stands; a new target here would walk it home and that is a bug the cancel step below only papers over). Keep it in a ref beside the previous presence.
  - `"roaming"` → `wander ?? HOME_POINT`.
  - `"parked"` while `cursorMode` is `"docked"` → `HOME_POINT`.
  - `"parked"` while following or pinned → the `resolveLocomotion` target, which is the pointer: it must still win, and it is not a "home".
  - `"aside"`, `"hidden"`, `"leaving"`, `"arriving"` → the exit leg, which is Task 6's override; until Task 6 lands they fall through to `HOME_POINT`.
  Keep the `resolveLocomotion` call — do not delete it, and do not let it be dead code for the docked case, which is what the last two lines say.
- **Cancel on leaving roaming** (spec §4.4): an effect that calls `legs.cancel()` when `freezesLegOnLeave(presenceInput)` is true and a leg was in flight. The predicate is `presence.ts`'s — do not inline row conditions here, and do not re-derive the hold. Use a ref of the previous presence so it fires on the transition only, and comment that the hot case is the reason (`Review Focus 4`).
  **Two of its `false` rows look like omissions and are not**, so comment each with its section:
  - §6.1's exit run — `hidden` and `aside` own the leg that carries the pet off the edge (Task 6). A cancel in the same commit freezes the pet where it stands; `exitPoint` is absolute in `x`, so no second exit leg is ever committed and Task 6's timer then culls a pet that never moved.
  - §7.5's `⌃⌥D` — the hold's parked row is the come-here-now, and cancelling it would freeze the pet instead of walking it home.
- **`⌃⌥D` needs no case here** (spec §7.5): `dock()` stamps `requestedAt` (Task 2), so the hold parks the pet — and a parked pet's target is `HOME_POINT`, which is the "come here now" the user asked for. When the hold expires, `presence` returns to `"roaming"` and this hook draws a **fresh** target, which is the "waits a beat, resumes wandering" — the beat is the hold. Write that in a comment: the absence of a `⌃⌥D` branch looks like an oversight and is not one.

- [ ] **Step 5: Verify**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS, with the suite **higher** than before this task (Step 1 added cases and removed none).

- [ ] **Step 6: Commit**

```bash
git add src/features/pet/useWander.ts src/features/pet/presence.ts src/features/pet/presence.test.ts src/features/pet/Pet.tsx
git commit -m "feat: the pet roams while the user is away"
```

---

### Task 6: `usePetVisibility` — the exit and the entrance

**Files:**
- Create: `src/features/pet/usePetVisibility.ts`
- Modify: `src/features/pet/Pet.tsx` (replace `if (!cursorVisible) return null`; the conditional clamp; the exit/entrance targets)

**Interfaces:**
- Consumes: `exitSide`, `exitPoint`, `legDurationMs` from `./presence` (Task 1).
- Produces:
  - `type VisibilityPhase = "in" | "leaving" | "out" | "arriving"`
  - `usePetVisibility(opts: { wantVisible: boolean; legMs: number; reducedMotion: boolean }): { phase: VisibilityPhase }`

  The hook takes and returns **no side**: the phase machine does not need one, and the frozen side lives in the
  caller's pre-exit anchor ref (Step 2), which is the one place it can be frozen without lagging a render behind
  the prop it froze. Two owners would be one too many, and the hook's copy would be the stale one.

- [ ] **Step 1: Implement the hook**

The phase machine of spec §6.2:

- `in` + `wantVisible` false → `leaving`.
- `leaving` → timer of `legMs + slack` → `out`. **A timer, not `transitionend`** (spec §6.3): the app ships WebKit, which has never executed this mechanism, and a transition that silently does not fire would leave the pet frozen half-off-screen.
- `out` + `wantVisible` true → `arriving` → timer → `in`.
- **From any phase, `wantVisible` true wins immediately** — the failsafe: `⌃⌥H` / `⌃⌥D` / `⌃⌥F` / `⌃⌥P` must recover the pet even if a timer never fired.
- `reducedMotion` → `leaving`/`arriving` are skipped entirely: `in` ↔ `out` in one step (§7.4).
- **`legMs` is read when a transition arms its timer, not in the effect's dependency list.** The value measured at the moment the exit began is the correct one; a later render passing a different `legMs` must not re-arm the leaving timer shorter and cull the pet mid-run.
- Clear the timer on unmount and on every transition.

- [ ] **Step 2: Wire it into `Pet.tsx`**

- `const wantVisible = cursorVisible && presence !== "aside";`
- **The exit geometry is computed from the last in-range target, never from the leg's live target.** Once `leaving` starts, the leg's target *is* `exitLeg`, so `legDurationMs(legs.target, exitLeg, …)` collapses to `MIN_LEG_MS` (120ms) and the phase machine culls the pet mid-run. Hold the pet's last in-range position in a ref — updated only while `phase === "in"` — and compute every piece of the exit from it:

  ```ts
  const anchor = useRef(legs.target);
  if (phase === "in") anchor.current = legs.target; // the freeze: stops moving with the leg
  const exiting = exitSide(anchor.current.x);
  const exitLeg = exitPoint(exiting, anchor.current, { windowWidth: window.innerWidth, halfWidthPx: PET_WIDTH / 2 });
  const legMs = legDurationMs(anchor.current, exitLeg, window.innerWidth);
  ```

  Reading `window.innerWidth` here is safe: the read precedes the commit that writes the position, which is the condition Task 4 established. `anchor.current` also pins the side — it stops updating the moment the exit begins, so a pet that runs off the right edge cannot flip to the left mid-run. `exitPoint` is absolute in `x`, so recomputing it during `leaving` is a no-op rather than a creep.
- `const { phase } = usePetVisibility({ wantVisible, legMs, reducedMotion });`
- **Render nothing only in `out`**: `if (phase === "out") return null;`. Task 7 turns this into a conditional around the rig rather than an early return — the bubble outlives the pet (spec §9) — so keep it as one statement with a comment naming that, and do not pre-build Task 7's split.
- The leg target while `phase` is `"leaving"` is `exitLeg` (an out-of-range coordinate — this is the only place one is allowed); while `"arriving"`, the first render must be `exitLeg` and the next the presence target, so the transition carries the pet *in* rather than from wherever the browser last painted (spec §6.4; the two-frame ordering is the fiddly part — a `useState` set in an effect is enough).
- The `arriving` timer reuses `legMs`. The entrance distance can differ from the exit's, because the pet is roaming and its new target is wherever it wandered to; the slack is what absorbs that, and a pet that appears before it has finished walking in is the symptom to look for (checklist item 6).
- **The clamp is conditional**: on the rig, `--x` is `clamp(…)` normally and the bare `x%` during `leaving` and `arriving`. Keep `--y`'s clamp in every phase — the pet leaves sideways, never vertically. Comment the pair, because an unconditional clamp here reads like an oversight and silently breaks the exit.
- The pet's pose during these legs needs no new rung: the target changes by a large distance, so `useLegs` reports `travelling` and the ladder plays `run` (base spec §10.2 row 8).

- [ ] **Step 3: Verify**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS. The phase machine has no unit test — it is timers and rendering, which this node-environment suite cannot exercise. Its evidence is the type checker and checklist items 1, 4 and 6.

- [ ] **Step 4: Commit**

```bash
git add src/features/pet/usePetVisibility.ts src/features/pet/Pet.tsx
git commit -m "feat: the pet runs off the edge and comes back when summoned"
```

---

### Task 7: The coordinate wrapper — the bubble's two anchors and the panel's two homes

The layout half of the increment: lift the coordinate so two elements can read it, put the bubble above the pet's head, and give the panel somewhere to be while the pet is away.

**Files:**
- Modify: `src/features/pet/Pet.tsx` (the wrapper; the rig becomes its child; the bubble joins it; the panel's second anchor and `resolvePanelSide`)
- Modify: `src/features/assistant/SpeechBubble.tsx` (placement)
- Modify: `src/features/assistant/Assistant.tsx` (drop its `<SpeechBubble />`)

**Interfaces:**
- Consumes: `resolvePanelSide` from `./presence` (Task 1); `PANEL_FLIP_X`; the `phase` and `presence` values from Tasks 5 and 6.
- Produces: no new exported names. `SpeechBubble` gains one prop choosing between its two anchors — `anchor: "pet" | "window"`, or the existing prop that already does this if there is one; `Assistant.tsx` no longer renders it.

- [ ] **Step 1: Read what the bubble does today**

`SpeechBubble.tsx:24-27` is the whole of the current placement: pinned bubbles sit at `left-(--x) top-(--y) translate-x-6 translate-y-6` (6px right and *down* from a bottom-anchored coordinate — i.e. on the pet), and everything else sits at `bottom-28 left-1/2 -translate-x-1/2`, the bottom centre of the window.

- [ ] **Step 2: Move the coordinate up and re-anchor the bubble**

- `Pet` renders one `fixed inset-0 pointer-events-none` wrapper carrying `--x` and `--y` in its `style`, and the rig becomes its child (`absolute top-(--y) left-(--x) …`, transform and transition unchanged). The wrapper owns the coordinate because the bubble needs it too. Its `inset-0` does not change what the clamps resolve against — `100%` was the viewport and still is.
- **Move `--x` and `--y` exactly as Task 6 left them.** `--x` is `clamp(…)` normally and the bare `x%` during `leaving`/`arriving`; `--y` is clamped in every phase. Do not rewrite the expression as a fresh unconditional clamp: that silently breaks the exit, because a clamped target stops the pet short of the edge while the phase machine still culls it on its timer. Move Task 6's two comments on the pair with them. This is the one line of Task 6's work that this task can destroy without noticing.
- The bubble is a sibling of the rig inside that wrapper, positioned above the sprite's box: `bottom` anchored at `var(--y)` (the pet's feet) plus the pet's height, or equivalently `top` at the same coordinate with a negative offset — pick whichever reads shorter and comment it, because the rig's bottom-centre anchor is the thing that makes the arithmetic non-obvious.
- Horizontally it is clamped inside the window:
  `left: clamp(8px, calc(var(--x) - 130px), calc(100% - 268px))` for a 260px bubble with an 8px gutter each side. `--x` is already a length (`clamp(72px, x%, calc(100% - 72px))`), so this composes. Give the bubble `w-[260px]` and let it wrap.
- **The bubble's visibility is its own** (spec §9): it renders whenever `bubble` is non-null, anchored above the pet when the pet is rendered and at the window's bottom-centre (`bottom-28 left-1/2 -translate-x-1/2`, today's non-pinned anchor) when the pet is absent. This preserves today's behaviour — `Assistant` renders it regardless of `cursorVisible` — which moving it into the rig would otherwise delete. Keep `role="status"` and `BUBBLE_TTL_MS` unchanged.
- **Task 6's `if (phase === "out") return null;` becomes a conditional around the rig — not an early return.** The bubble outlives the pet (spec §9: a message must never be lost to the pet's absence, and the latch is absolute, §4 row 1), so `phase === "out"` renders the wrapper with no rig inside it and the bubble in its window-anchored position. An early `return null` here is the exact regression §9 was written to prevent, and it would look deliberate.
- `Assistant.tsx` drops its `<SpeechBubble />`.

- [ ] **Step 3: Give the panel its second home**

- `panelVisible` becomes `mode === "docked" && cursorVisible`: the latch removes the panel, exactly as today (where the whole rig unmounts), while the *automatic* away behaviour does not (spec §8.1).
- When `presence === "aside"` or `phase` is `"leaving"` / `"arriving"`, the panel renders at the wrapper level, `absolute top-4 right-4` — so it never travels out of the window.
- Otherwise it stays where it is: `absolute top-1/2 w-[240px] -translate-y-1/2` with `left-full ml-3` / `right-full mr-3`.
- `panelOnLeft` becomes `resolvePanelSide(legs.target.x, legs.travelling, previousSide.current)`, with a ref holding the last decided side, updated on every render where `travelling` is false. Delete the comment block at `Pet.tsx:107-121` that explains why the flip cannot fire — it can now, and the carry-forward that said so is closed. Replace it with one comment saying the decision is taken at rest and held mid-leg, and why (the rendered position is not readable in TS while CSS owns the interpolation).

- [ ] **Step 4: Verify**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/features/pet/Pet.tsx src/features/assistant/SpeechBubble.tsx src/features/assistant/Assistant.tsx
git commit -m "feat: the bubble rides the pet, and the panel keeps its place"
```

---

### Task 8: Documentation, and the one manual acceptance checklist

**Files:**
- Modify: `docs/superpowers/specs/2026-10-17-pet-presence-and-wander-design.md` (status line)
- Modify: this plan (append the checklist)
- Modify: `README.md` (only if it names the panel's position — check first)

**Interfaces:**
- Consumes: every "a human should verify" step in Tasks 1–7.
- Produces: the checklist a human works through once, and the pointer that gets them there.

- [ ] **Step 1: Write the manual acceptance checklist**

Append a `## Manual acceptance checklist` section to this plan. **That section is the artifact and the
single source of truth for what a human tests**; it is at the end of this task, and the eleven items the
brief enumerated are written out there and not here, so that the two copies cannot drift apart (they
already did once — this step's restatement lacked the four additions below).

It must contain, in the order a human would actually test them, and each with the **expected** result
written out (not just the action), the brief's eleven items — recovery (§4.1, §11), roaming (§7), getting
out of the way (§6.1), foot-slide (§7.3), follow feel (§5.3), the bubble (§9), the bubble with the pet
latched away (§9), the panel's side flip (§8), the hot machine and its cancel (§4.3–§4.4), reduced motion
(§7.4), and the WebKit carry-forward (§11) — plus the four additions this run's own findings require:

- the mid-leg interruption check (Task 6's Finding K — and it tests the recovery property, not the edge
  or the speed, because both of those are the residual §14 records);
- the bubble's **topmost** position, which the horizontal-only item would have shipped green over
  (Task 7's ruling);
- item 9's second clause, for the same Task 6 residual;
- item 2's panel clause (spec §8.1).

Two rules the section states for itself, and this step must not contradict them: the item numbers are
fixed and are not renumbered (two documents cite them — this plan, and the spec's §11 risk table), and
every item's limitations are stated as limitations rather than as pass criteria, with the method that
reaches each case written out.

- [ ] **Step 2: Update the design doc's status**

Change its status line from "design, awaiting approval" to record that it was approved and implemented, with the date, and note anything the build changed from the design — if nothing did, say so explicitly, because a reader cannot tell "implemented exactly" from "the doc was never revisited".

- [ ] **Step 3: Check the README**

`README.md` still names the retired overlay window (a known staleness from the previous run). If it describes where the stats panel or the pet sits, correct those sentences; if it does not, leave it and say so in the commit body rather than expanding scope.

- [ ] **Step 4: Final full evidence**

Run: `pnpm test && pnpm exec tsc --noEmit && cargo check --manifest-path src-tauri/Cargo.toml`
Expected: all green. Record the test count in the commit body. It is expected to be **higher** than the 81 this branch started with — Tasks 1–2 added far more than Task 4 removed (its four `locomotion.test.ts` cases, for the `travelling`/`facesLeft` outputs this plan deletes). The count at Task 4's close was 124.

- [ ] **Step 5: Commit**

```bash
git add docs/
git commit -m "docs: the checklist for the pet's presence, and what changed"
```

---

## Manual acceptance checklist

**This is the increment's only execution of the leg machinery on the shipping engine** (spec §11, the
carry-forward). The suite has no renderer — `vitest.config.ts` is `environment: "node"`, there is no
testing library in the project — so the pure half (`presence.ts`) is covered hard and everything below is
a human eye on WebKit for the first time. The spec's status line sends a reader here; this section is where
the increment's visual claims are settled.

**The item numbers are fixed and are not to be renumbered.** Two documents cite them: this plan (its
`Review Focus` cites 3 and 9, and its task steps cite 1, 4, 5 and 6) and the spec's §11 risk table (3 and
5). Numbering the new check `4` would have shifted every citation to an item at or above 4 — five citation
sites, the 4s, 5s, 6s and 9s — while leaving the citations to 1 and 3 intact, so the check is numbered
**3b** instead and items 4–11 keep the numbers they were written with. (Two of those citing sites were
already doubtful before this section existed and are left alone: `:35` sends the idle-hook half to item 3,
where item 2 is the check that exercises the idle path, and `:478` sends the entrance symptom to item 6
rather than to item 1 or 2. Neither is made worse here, and neither is re-pointed without the owner of
that claim.)

Work through them in this order. Recovery comes first because a stuck-invisible pet is the one failure worse
than not having the feature (spec §11).

1. **Recovery, because a stuck-invisible pet is the one failure worse than not having the feature** (spec §11).
   Get the pet roaming (item 2's wait), then press `⌃⌥H` mid-walk.
   - *Expected:* it runs to the nearest edge and vanishes — a run, not a pop. (**"Nearest" is true of a pet
     at rest.** A pet interrupted mid-leg can leave by the edge nearer its *destination*, which is possibly
     the farther one; 3b states that as the recorded limitation it is, and it is not a failure of this item.)
   - Press `⌃⌥H` again. *Expected:* it comes in from that same edge and resumes.
   - Repeat **while typing continuously**. *Expected:* the pet comes in and **stays for its hold**
     (`EXPLICIT_HOLD_S = 10`, `presence.ts`), then leaves — it must not flash in and leave straight away.
     That flash is spec §4.1's bug: the summon key is itself input, so without the hold row `⌃⌥H` is a no-op.

2. **Roaming** (spec §7). Leave the machine alone for 15s (`AWAY_AFTER_S`) — touch nothing (that is the
   whole method; any input resets the clock) — and watch for a couple of minutes.
   - *Expected:* the pet walks between points across the screen, pausing 2–6s between legs
     (`DWELL_MIN_MS`–`DWELL_MAX_MS`), reaches both side edges without clipping, and never performs a walk on
     the spot (a target the clamp then eats). Give it several legs: targets are drawn at random inside the
     safe box, so one or two legs will not visit both edges.
   - *Expected, the panel:* **while the pet roams, the stats panel stays beside it** — it rides the pet at
     every wander target and never detaches or trails. **Only the latch (`⌃⌥H`) may remove it while the pet
     is docked and roaming** (spec §8.1: `aside` keeps the stats, `hidden` takes them; item 1's latch and
     this one are the contrast that proves the split). The panel is *legitimately* absent the moment you
     enter `⌃⌥F`/`⌃⌥P`, where it is hidden by design because a panel glued to the pointer covers the thing
     being pointed at — so do not read its absence there as this check failing. **One thing on a wander leg
     is *not* this check failing either**: on a leg drawn across the window the panel can hang past the far
     edge for the leg's last stretch before it snaps back (spec §14's third departure). That is the third
     recorded limitation in the closing note below, not a detach and not a trail.

3. **Getting out of the way** (spec §6.1). Leave the machine alone until the pet is roaming (item 2's wait),
   then move the mouse.
   - *Expected:* the pet walks to the **nearer** edge and vanishes; the stats panel moves to the window's
     top-right corner (16px in from each edge) and stays legible — it does not ride the pet out of the
     window and does not disappear. As in item 1, "nearer" is the at-rest case; 3b covers the interruption.
   - Stop for 15s. *Expected:* the pet returns and the panel comes back to its side.

**3b. Interrupting a leg mid-walk** (spec §4.4, §6.1). Let the pet start a long leg — watch it until it is
committed and moving across the screen — then move the mouse mid-walk. Repeat a few times, on legs going
both ways.

This is the check for the *recovery* property, and the property is what ships: **the run and the phase
timer agree.** The pet completes the run it declared, reaches an edge, and is gone — it must **not vanish
mid-window**, cut while it is still on screen on a run that had not finished. **"Vanishing mid-window" is
§14's own name for that failure, and it names one failure, not two.** It is **not** §6.1's — §6.1 specifies
only which edge the exit runs to and says nothing about the pet being visible when it goes — and it is not
either of the *other* two failures the exit introduced, which are different things named elsewhere: §2:90-92's
**"stuck invisible"**, a pet that left the window and never came back, and §6.3:435-436's transition that
**silently never fires** and leaves the pet frozen half-off-screen mid-run. A pet *culled while it is visibly
still travelling* — the phase timer and the run disagreeing — is this item's failure, and neither of those.
§6.3's failsafe is aimed at the other two, the frozen transition being the first of item 11's three WebKit
signatures (`:842-845`), which is where those are hunted. Then bring it back:
**`⌃⌥P` or `⌃⌥D` once, or `⌃⌥H` *twice*.**

**`⌃⌥H` once does not bring it back here, and that is not a defect.** 3b's action hides the pet by the
*away* rule with the latch still on — `cursorVisible` is `true`, which is why the pet is being run out at all
— so one `⌃⌥H` is the latch switching **off** (`store.ts`'s `toggleCursorVisible`), which is `hidden` by
`resolvePresence`'s row 1, and nothing renders in either state, so the two are indistinguishable on screen.
The second press turns `cursorVisible` back on and, being a gesture, is stamped (`requestedAt`), so row 7's
hold parks the pet in for `EXPLICIT_HOLD_S`. Item 1 is the genuinely different case and does **not**
contradict this: there the tester presses `⌃⌥H` first, so `cursorVisible` is already `false` and a single
press *is* the summon. The two items differ in which state the pet is hiding *from*, not in what the key does.

- *Known limitation, not part of this pass or fail* — **the edge and the speed.** The exit's side and its
  duration come from the leg's **destination**, not from where the pet is painted (`legs.origin` is
  `frozen ?? leg.armedFor`, `useLegs.ts`; the code says so at `Pet.tsx:239-243`). So a pet interrupted
  mid-leg may leave by the edge nearer its **destination** — possibly the farther edge, against §6.1's
  "nearer side edge" — and may **sprint**, worst case about **8× `PET_SPEED_PX_PER_S`** (a pet picked up at
  `x = 56` walking to `x = 944` declares 524ms for a walk that truly takes 4075ms). Both are shipped,
  accepted and bounded (Task 6's Finding K; spec §14), and **both are expected here**: a tester who reports
  either as a defect is reporting the residual, not a regression.
- *What would be a defect* — four things, each of them visible on screen and none of them the crossing
  recorded above: the pet **vanishing mid-window** with the sprite still partly visible (§14's name for it —
  the two *other* exit failures are named at §2:90-92 and §6.3:435-436, and are not this one; the paragraph
  above says how they differ); the pet **stopping where it stands and staying on screen** instead of
  completing its run off the edge — the away rule's exit never took; the pet **turning around mid-run**, since
  the side is frozen when the run begins, so a pet that heads right and then leaves by the left edge has lost
  it; or the pet **not coming back at all** when summoned by one of the routes above.

4. **Foot-slide** (spec §7.3). Watch a long leg, and **touch nothing** while you watch — a mouse move turns
   it into 3b's interrupted case.
   - *Expected:* the legs roughly match the ground covered and do not skate. If they do, `PET_SPEED_PX_PER_S`
     in `presence.ts` is the one knob (`320` as shipped). The art's stride length is not recoverable from the
     sheet, so a human eye is this value's only test.
   - One thing this item is **not** measuring: the sprint 3b records. An interrupted leg is timed from the
     wrong end by design, so a pet that leaps after the mouse moves is that residual, not a mis-set
     `PET_SPEED_PX_PER_S` — judge the speed on legs you did not interrupt.

5. **Follow feel** (spec §5.3). Press `⌃⌥F`, then move the pointer.
   - *Expected:* the pet trails the pointer by about two 60ms samples (`MIN_LEG_MS = 120` floors each follow
     leg) — tighter than the old flat 500ms by design, and it should read as *following*, not as snapping to
     the cursor.

6. **The bubble** (spec §9). This item tests the horizontal axis **and the vertical one**; the vertical one
   is where the increment had a defect.
   **Position the pet with `⌃⌥P`, not `⌃⌥F`.** Both put the pet at the pointer, but `⌃⌥F` *also* writes its
   own message — "Following your mouse" (`store.ts`'s `toggleFollowMouse`) — and `⌃⌥T` writes only into an
   empty slot (`if (!store.bubble)`, `useAssistant.ts:62`), so with `⌃⌥F` first you would never see the
   sentence described below. `⌃⌥P` moves the pet without touching the bubble, so `⌃⌥T` still lands.
   **What `⌃⌥T` can trigger is one fixed message.** "Testing, one two three! Ready to help on your screen."
   (`useAssistant.ts:62-68`) — two lines, ~59px — and only when no message is already live; if one is, wait
   out its `BUBBLE_TTL_MS = 20s`. **Every criterion below therefore fixes the pet's height as part of its
   method, and that is not fussiness**: the bubble's anchor is a fit test (`SpeechBubble.tsx:146-150`), and
   *height* is the axis it tests. The message is **58.5px** of box — the "~59px" above — and the fit test
   needs about **81px of clear room above the pet's head** (`58.5 × 1.25 + 8 = 81.1`: the talking bounce lifts
   the box by a quarter of its own height and a transform is invisible to layout, so the fit test spends that
   quarter against the room available). A *long* message needs a real assistant answer (`⌥Space`, with the
   assistant configured), which is the only route to one.
   - **Left and right**: put the pointer at the **far left** of the screen **and about halfway down it** —
     mid-height, not the top corner; the height is load-bearing and the bullet after this one says why —
     press `⌃⌥P`, let the pet arrive, then `⌃⌥T`. Repeat at the **far right**, at the same height.
     *Expected:* the bubble sits above the head, never on the face, and stays inside the window's side edges.
   - **A pointer near the top of the window is the Top case, not a failure of the bullet above.** The pet's
     feet stand at the pointer's height — pinned one pet-height (156px) below the top edge once the pointer
     goes above that floor — and the fit test needs **`156 + 81 = 237px`** of window *above the feet*: the
     span from the window's top edge down to where they stand, not room below the pet, which the fit test
     never measures. So a pointer in the window's **top ~237px — just under 30% of its height, a little over a
     quarter of it** — leaves too little room above the head and the bubble takes the window anchor instead:
     that is the **Top** bullet's fallback, reached for the same reason, and by design. About halfway down the
     window the head leaves ~260px, so the bubble hangs above it, which is what the bullet above asks for.
     Both bands are correct behaviour, and neither puts a message on the face.
   - **Top**: move the pointer to the **very top of the screen**, press `⌃⌥P`, let the pet arrive, then
     `⌃⌥T`. *Expected:* **the bubble is fully visible** — with the pet's head at the window's top edge there
     is no room above it, so the bubble switches to the window's bottom-centre — and, with the fixed
     two-line message, it does not cover the pet. (Anchored above the head there, it would be **entirely**
     off screen at every message length; that was the bug.)
   - *Known limitation, not part of this pass or fail* — and, stated plainly, **not exercised by this
     checklist at all.** A message whose *text* is taller than **222px, about 10.5 lines or ~57 words** at
     `w-[260px]`, with the pet standing about **442px down** — that is its *feet*, the coordinate the pointer
     sets; its head is one pet-height (156px) higher, at about 286px, which is the `headroom` the band is
     measured at — can still be drawn over the pet by the window anchor, because no vertical placement exists
     in that band (spec §14). Note the unit: 222px is the threshold in text height; the fit test's own `278px`
     figure for the same point is that number lifted by the bounce's quarter (`1.25 × 222.4 = 278`), which is
     what makes the band easy to understate. No hotkey reaches it — it needs a real multi-paragraph answer —
     so it is recorded here so that a tester who meets it does not file it as a regression, and not offered as
     a criterion.

7. **The bubble with the pet latched away** (spec §9). **Position the pet first, and at mid-height** — item
   6's method, for item 6's reason: put the pointer at the **far left (or far right) and about halfway down
   the window**, press `⌃⌥P`, and let the pet arrive and stand there. Then `⌃⌥H` to hide the pet, then `⌃⌥T`.
   - *Expected:* the bubble ends up at the window's **bottom-centre**. A message must never be lost to the
     pet's absence.
   - **It is not immediate, so watch the whole run before judging it.** `⌃⌥H` starts the exit *run*, and the
     pet stays drawn for all of it — up to `legMs + PHASE_SLACK_MS ≈ 4.25s` — so a live message **rides the
     departing pet**, above its head and held inside the window's side edges by the bubble's own clamp, and
     the anchor **cuts** to the window's bottom-centre only when the pet's phase reaches `out`. The ride is
     the pet-anchored case working as designed, not this item failing; the cut is what the item is about.
     **The ride is conditional on the height, which is why the step above is part of the method**: it is item
     6's fit test again, and it passes from mid-height down, where the head leaves ~260px against the 81px a
     fixed two-line message needs. The bullet after this one is the height at which it does not.
   - **From item 6's Top position there is no ride and no cut at all, and that is by design too.** A tester
     who arrives here with the pet at the window's top edge — item 6's last positioning bullet, and the state
     the checklist's own order leaves behind — sees the bubble at the window's **bottom-centre from the frame
     it appears**, with nothing travelling and nothing cutting. The reason is the same fit test: the exit run
     **keeps the pet's height** (`exitPoint` carries `from.y`, `presence.ts:157-165`), so a pet standing at
     the top edge exits along the top edge and `headroom` is 0 or so for the whole run — `above` is false from
     the first frame, and the anchor has nothing to switch from. The pet still leaves by the same run; the
     item's expected outcome — the message ends at the window's bottom-centre — is reached either way.

8. **The panel's side flip** (spec §8). Get the pet to the far right first — item 6's `⌃⌥P` route does it —
   then press `⌃⌥D`.
   - *Expected:* the panel **never runs off the window edge** — at no point on the way in is it half past the
     window's edge. What you will actually see, in place of any claim about "the side it settled on": the
     panel is beside the pet as soon as it appears, on the pet's **left** (the side it was already on while
     the pet stood at the far right), and it **stays there for the whole walk in**; when the pet settles at
     home the panel **changes sides in one step** to the pet's right. The side is decided at rest and held
     through the leg, which is what makes the walk in safe; the flip is a jump at the settle, not a walk.
     (Watch the panel's **position**, which is observable; the ~100ms timing that motivates the rule is not,
     so do not try to clock it.)

9. **Hot machine, and the cancel that goes with it** (spec §4.3–§4.4, `Review Focus 4`) — the one item whose
   trigger is not a hotkey, so here is the method. The tone is `hot` at **90% CPU or memory, or 92°C**
   (`HOT_PERCENT` / `HOT_CELSIUS`, `tone.ts`), and the CPU reading is **whole-machine**
   (`system.global_cpu_usage()`, `stats.rs:95`) rather than per-process — so the load has to be sized to the
   machine, and on this one's **10 cores** a single-digit number of spinners is not enough: eight `yes`
   processes peak at about **80%**, which is `warn`, not `hot`, and produces no slump. From another terminal,
   started **after the pet is already walking** — and **one command does the whole run, cooling included**:
   `sleep 25; for i in $(seq 1 16); do yes > /dev/null & done; sleep 30; pkill yes`. The load starts 25s in
   and releases itself 30s later, so **press Return and then touch nothing until the run is over.** Leave it
   ~10s after the load starts for the sampler (one reading a second) to catch up, then **read the panel's own
   `cpu` gauge and confirm it is at 90 or above *before* you watch for anything**. Nothing here is input — the
   shell only sleeps, and the spinners are CPU load — so the pet roams while the machine heats, halts when the
   tone goes `hot`, and is free to start its next leg while it cools. (The leading `sleep 25` is the away
   rule's own window: the typing that launches the command is itself the last input event, so the pet is
   `aside` for the first ~15s and walking again by the time the load lands.) **Cooling is scheduled rather
   than typed because a keystroke would break the bullet below**: `idle` counts *any* input (`idle.rs` reads
   `CGEventSourceSecondsSinceLastEventType(…, ANY_INPUT_EVENT_TYPE)`, and the app polls that reading once a
   second, `IDLE_POLL_MS = 1000`), so a `pkill yes` typed in
   this terminal once the gauge was high would clock the tester as present — presence would leave `hot` for
   the `idle < AWAY_AFTER_S` row and send the pet off the near edge for a ~15s absence, instead of resuming
   it. `sleep`, `seq` and `pkill` ship with macOS; `timeout` does not, which is why the command ends itself.
   **Whether it actually got hot is part of the check, not a precondition for it.** If the gauge stays below
   90 with 16 spinners running, this item **does not pass**: record it in the report as unexecuted, with the
   peak number you saw, instead of moving on quietly. `Review Focus 4`'s behaviour has no automated test
   anywhere, so this item is its only execution, and an unexecuted item has to be visible as one.
   - *Expected:* the pet **stops where it stands and slumps** — it must not glide on to its target and slump
     there, and the pose and the motion must agree.
   - Then let it cool — **with your hands off everything**, which is what the method's `sleep 30; pkill yes`
     is for. *Expected, both halves:* the next leg starts **from where it actually stopped**, and there is
     **no jump** — the halt's cancel re-anchored the pet at the point it froze, so the resuming walk begins
     exactly there. **It does not stand still for a dwell first**: cooling returns presence to `roaming` in
     one step, and `useWander` draws a **fresh** target on that same activation (`useWander.ts:85`), so the
     next leg is armed as soon as the tone leaves `hot`, with no beat before it. The dwell is the beat
     *between* a roam's legs, not the way back into one; the stand-still to watch for here is the halt itself,
     in the bullet above. That first target is drawn from the pet's **home** point rather than from where it
     stopped, so the resuming leg may be a short hop or a long walk — both are expected, and neither is a
     drift. **A `pkill yes` typed by hand here would show you something else entirely** — presence would go to
     `aside`, the pet would run off the near edge, be gone for ~15s and come back to a leg drawn from home —
     and that sequence is the away rule working, not this bullet failing. Cooling has to arrive with no input
     for the bullet to be about the cancel.

10. **Reduced motion** (System Settings → Accessibility → Display): turn it on.
    - *Expected:* no walking at all and no exit run — the pet appears and disappears in one step, at its
      target or absent — and its idle loop still animates (`globals.css:122` exempts `.pet-sprite`).
    - **Turning the setting on is part of the check, not a precondition for it.** If you cannot change the OS
      setting, or you skip this item, record it in the report as **unexecuted** and say which half you did
      not run, rather than moving on quietly: `usePrefersReducedMotion` has no automated test anywhere (the
      suite has no renderer), so these two lines are its only execution, and a skipped item has to be visible
      as one — the same rule item 9 carries.

11. **WebKit, which has never executed any of this** (carry-forward; spec §11).
    - *Action:* work items 1–10 against the running build on this machine. The engine that ships is WebKit
      and it has run none of this machinery before, so these runs *are* the first execution anywhere — the
      point of the item, and the reason item 3b's and item 6's failures would be new information rather than
      a flake.
    - *What would fail, so this is checkable rather than a restatement:* three WebKit-specific symptoms, each
      named because the design routes around it — a pet **frozen half off the edge** (a transition that never
      fired while the phase timer culled it anyway, §6.3); the bubble **at the wrong anchor on the frame it
      first appears**, instead of after its own layout measurement; and a bubble that **slides** across the
      window when it changes anchor rather than cutting (§9's ride, whose two halves are only correct
      together). *Expected:* none of the three appears. If one does, capture it — the dev inspector is on the
      dev build — and record the engine and the phase, because no automated result exists to contradict it.

**What this checklist is not.** It is not automated evidence, and passing it does not make the layout tested:
nothing in the suite renders, so the bubble's two anchors, the panel's two homes and the phase machine are
verified by the eye and by arithmetic alone (spec §14). **Its three recorded limitations — a long message over
a high-standing pet (item 6), an interrupted leg's edge and speed (3b), and the panel hanging past a window
edge on the tail of a full wander leg (§8) — are stated rather than fixed**, and all three are expected
behaviour: read them before filing anything seen there as a defect.

The third is the one a tester is most likely to meet *without* looking for it, because it happens in ordinary
roaming: on a wander leg drawn from one end of the safe box to the other (roughly 944 → 56 grid at W=1280) the
panel is held on the side it had when the leg began, so once the pet's centre comes within **324px** of the
edge it is heading for — the panel's own 240px, its 12px gap, and the pet's 72px half-width — that panel
**hangs progressively past that edge** — entirely off screen in the final frames — before snapping to the
correct side when the leg settles. It is recorded in full, with its arithmetic, its duration and the reason
no side rule that the code can compute avoids it, in spec §14's third departure. It is not a pass/fail
criterion here, and a tester who reports it is reporting the residual, not a regression.
