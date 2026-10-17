# Sprite pet — presence, wander, and the bubble

**Status:** approved and implemented, 2026-10-17, on `feat/sprite-pet-overlay`; the
manual acceptance checklist that every task deferred its visual verification into is
the `## Manual acceptance checklist` section of
[the plan](../plans/2026-10-17-pet-presence-and-wander.md), and §14 records the two
places the build departed from this document. Extends
`2026-10-16-sprite-pet-overlay-design.md` (hereafter **the base spec**), whose
phases 1–3 have shipped on `feat/sprite-pet-overlay`.

**Scope:** base spec §11 phase 5 (**wander**) plus the four things the user
found by hand-testing the shipped pet: the bubble covering its face, the pet
having nowhere to go while the user works, the hide/summon key having no
animation, and the panel-side flip that phase 3 could not reach.

This document answers base spec §13's open question *"exact wander algorithm
(target selection, dwell distribution, walk speed)"* and *"bubble anchoring
geometry once the pet moves"*, and it settles *"whether the pet hides when the
assistant window is hidden"*.

---

## 1. What the user asked for, in their words

Verbatim, from hand-testing:

> its good 2 thing i noticed thinkin it showin on face ..unabek to chaneg the
> mption of it..it betetr to have a shaoe cut to hide and call it back..and
> also it wnto wakign aorund

> it shoudl roam around when im not doing ayntyign and ..if im doign somehgin
> walkgni a side place or go in hide.till i resumong

> if we click the hide key it should run toward the edeg then wanshi wimailr
> to that when i enable it back to comeback

> yes but when it hidden it so to side and vanish

Read as one behaviour, in the user's priority order:

1. **The thinking bubble sits on the pet's face.** Move it off the pet.
2. **The pet should wander** while the user is doing nothing.
3. **While the user is doing something, the pet should get out of the way** —
   walk to the side **and vanish** — and stay gone rather than keep milling
   around the screen.
4. **`⌃⌥H` should be an exit, not a pop**: the pet runs to the nearest edge,
   disappears, and comes back only when the key is pressed again.
5. The return trip is the same gesture in reverse.

The user also asked whether a UI control or a shortcut for hide/summon already
exists. **Answer: `⌃⌥H`** (`lib.rs:26` → `assistant://toggle-cursor` →
`useAssistant.ts:83` → `toggleCursorVisible`), and there is **no** UI control,
nor can there be one without the deferred grabbability work — the stage is a
fullscreen click-through window (§9 of the base spec), so it has no clickable
surface at all. That is not a gap to close here; it is why the hotkey is the
control.

---

## 2. Goals, non-goals, anti-goals

**Goals**

- While the user is away, the pet roams the screen on its own: pick a target,
  walk, dwell, repeat.
- While the user is active, the pet walks to the nearer side edge and vanishes.
  It comes back by itself when the user goes quiet again.
- `⌃⌥H` runs the pet off the nearest edge and it stays gone until `⌃⌥H` again.
- The bubble rides the pet without ever covering it.
- The pet is visible whenever the assistant has something for the user
  (a confirmation, an answer, a tool run) — it never hides a signal.
- Nothing regresses when the new signals are unavailable: reduced motion, a
  platform whose idle time cannot be read, or a machine that is hot.

**Non-goals (not in this increment, and not because they were forgotten)**

- A grabbable pet, and with it any on-screen UI control (base spec §9, §11).
- The pet as the OS cursor.
- Multi-monitor roaming (base spec §8.1 — primary monitor only, accepted).
- Making the bubble interactive, or click-to-dismiss.
- Foot-slide-perfect locomotion: the art's stride length is not knowable from
  the sheet (see §7.3), so the speed is a tuned constant, not a derived one.

**Anti-goals — what would make this a failure even though it works**

- A pet that wanders under the user's cursor while they are aiming. **This is
  prevented structurally, not by a heuristic**: roaming only happens while the
  user is idle, and idle is defined by *no input at all* (§4.2). The moment the
  mouse moves, the pet is in its exit leg.
- A pet that leaves the window and never comes back. The exit leg is the first
  time in this codebase that the pet is allowed outside the clamp, so "stuck
  invisible" is a new failure mode and it gets a failsafe (§6.3).
- A pet that walks away mid-gesture, interrupting a `working` / `thinking` /
  `waiting` pose to start a leg. §4.4 makes assistant activity freeze movement.
- Visible teleporting. Every leg is an interpolated walk with a duration; the
  only jumps are under reduced motion, which is deliberate (§7.4).
- An idle poll that costs measurable CPU on an always-on window (§4.2).

---

## 3. What already exists that this builds on

| Piece | Where | What it gives us |
|---|---|---|
| `⌃⌥H` → `cursorVisible` | `lib.rs:26`, `useAssistant.ts:83`, `store.ts:119` | The **latch** already exists. `cursorVisible` is the user's "I want the pet" bit, and it is already set to `true` by every explicit gesture that wants a visible pet (`pointAt`, `dock`, `toggleFollowMouse`) — which is exactly the precedence we want. |
| The rig's clamp | `Pet.tsx:160-163` | Keeps the pet wholly on screen. The exit leg must lift it (§6.2). |
| The panel's side flip | `Pet.tsx:121`, `panelOnLeft = target.x > 600` | Specified in phase 3 and unreachable there. Wander makes it live *and* makes its input wrong (§8). |
| `travelling` / `facesLeft` | `locomotion.ts:43-46` | Derived from the previous **target**. Correct for a moving pointer, wrong for a leg with a fixed target (§5.4). |
| Reduced motion | `Pet.tsx:36`, base spec §10.5 | Already forces `docked`. Presence must not undo it. |
| Hot machine halts roaming | base spec §10.4 | Already ruled; presence implements it (§4.3). |
| `Hud` rides the pet | `Pet.tsx:186-194` | The pattern the bubble will follow. |

---

## 4. Presence — the model

One derived value, in one pure module, so the pet's *position policy* is
testable without a renderer (the repo's existing split: `locomotion.ts` and
`state.ts` are pure and tested; `Pet.tsx` is the renderer).

```
presence = resolvePresence({
  cursorVisible, mode, busy, tone, reducedMotion,
  idleSeconds,            // null = unknown (no OS support, or no reading yet)
  explicitRequestMsAgo,   // null = no explicit gesture since the app started
})
```

`presence ∈ "hidden" | "parked" | "halted" | "aside" | "roaming"`.

| # | Condition | presence | Where the pet goes |
|---|---|---|---|
| 1 | `!cursorVisible` | `hidden` | Runs off the nearest edge; stays gone until `⌃⌥H`. |
| 2 | `idleSeconds === null` (unknown) | `parked` | Home, visible, no auto-behaviour. |
| 3 | `mode !== "docked"` (following or pinned) | `parked` | To the pointer. Presence does not apply: an explicit follow or point is a request to *see* the pet there. |
| 4 | `busy` (assistant acting, thinking, talking, or a confirmation pending) | `parked` | Home, visible, holding its pose. |
| 5 | `reducedMotion` | `parked` | Home, visible, and it never walks (§7.4). |
| 6 | `tone === "hot"` | `halted` | **Nowhere** — it stops where it stands and slumps (§10.4's "where it is"). |
| 7 | an explicit gesture within `EXPLICIT_HOLD_S` | `parked` | Home, visible — see §4.1, this row is not optional. |
| 8 | `idleSeconds < AWAY_AFTER_S` | `aside` | To the nearer side edge, then gone. |
| 9 | otherwise | `roaming` | To wander targets (§7). |

**Read the order as precedence.** The placements that are judgement calls are
mine, marked as such:

- **Hot outranks away (6 above 8), my call.** §10.4 makes the pet's behaviour
  encode machine load, and the slump *is* the signal; hiding it to be polite
  loses the whole point of the state. A hot machine is also rare and transient,
  so the cost of showing the pet at a moment the user is busy is small. The
  alternative — hide first, so a hot machine is invisible exactly when you are
  working on the thing that is hot — is defensible and reversible by swapping
  two rows.
- **Assistant activity outranks away (4 above 8), my call.** The pet is the
  confirmation surface: `waiting` is what tells the user a tool wants approval.
- **`⌃⌥H` outranks everything, including rows 3 and 4 (row 1 is absolute).** The
  user's explicit "go away" wins over the assistant's wish to be seen. Two
  things make that safe rather than lossy: a pending confirmation is asked by
  `ConfirmAction`, which is its own always-visible surface and not part of the
  rig, so hiding the pet never hides a question; and an assistant-driven
  `point_at` un-hides the pet **by writing the store** (`pointAt` sets
  `cursorVisible: true`, `store.ts:91-96`) rather than by outranking row 1.
- **Unknown is not idle (row 2), and this is a bug the builder check caught.**
  Without it, `null` fails row 8 and lands in row 9 — so a platform with no idle
  implementation would roam the pet around a working user, which is
  anti-goal number one, arrived at structurally. It also covers a transient that
  happens on every launch on *every* platform: `useInputIdle` is a React Query,
  so `data` is `undefined` until the first poll resolves, and `undefined` must
  read as "unknown, assume active", not as "idle". The pure function takes
  `null` for unknown; the hook is responsible for never passing `undefined` in.

`busy` reuses the signals base spec §10.2 already defines:
`activity !== "idle" || pending !== null || talking`.

### 4.1 An explicit gesture must suppress the away rule — the flapping bug

**This is the second bug the builder check caught, and it is fatal to the
feature as first written.** `idleSeconds` measures *hardware input*, so pressing
a hotkey resets it: the moment the user presses `⌃⌥H` to summon the pet, `idleSeconds`
is ~0, row 8 fires, and `wantVisible` (§6.2) is false. The pet would run in and
immediately run back out — a flash, then gone for another 15s. Since the hotkey
is the *only* control for the pet (§1: there is no clickable UI on a
click-through stage), that makes summon a no-op. `⌃⌥P` and `⌃⌥F` escape only
because they land in row 3, which outranks row 8.

The fix is row 7: **every explicit gesture stamps a time, and a stamp younger
than `EXPLICIT_HOLD_S` parks the pet, visible.** The gesture set is the four
hotkeys that show the pet (`⌃⌥H` summon, `⌃⌥D`, `⌃⌥F`, `⌃⌥P`).

- `EXPLICIT_HOLD_S = 10`, my call, and one taste knob. Long enough that summoning
  during a task gives a real look; short enough that the away behaviour still
  works in a session of continuous input. It is deliberately **not refreshed by
  further input** — a hold that input extended would, in any session where the
  user keeps typing, suppress the away rule forever, which is the feature
  deleting itself.
- The stamp lives in the assistant store, beside `cursorVisible` and
  `cursorMode`: one `requestedAt: number | null` field written by
  `toggleCursorVisible`, `dock`, `pointAt` and `toggleFollowMouse`. Nothing in
  the store records *when* a gesture happened today.
- It is an input to `resolvePresence`, so it is covered by the pure tests: the
  one case that matters is "active user + fresh gesture → `parked`", and its
  twin "active user + stale gesture → `aside`".

### 4.2 Who counts as "away"? — the one genuinely new capability

Nothing in the app can currently tell whether the user is touching the machine.
This needs a real signal, and it needs to be a *Rust* one:

- **Chosen: seconds since last input event, from the OS.** macOS:
  `CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateCombinedSessionState, kCGAnyInputEventType)`
  — one CoreGraphics call, covering keyboard and mouse together. Windows:
  `GetLastInputInfo` + `GetTickCount`. Both are ~15 lines behind one command.
- **Rejected: polling the cursor position** (the app already has
  `cursor_position`) and calling a motionless cursor "idle". It costs nothing
  to build and is wrong in the common case: someone typing, playing with a
  gamepad, or watching a video with one hand on the keyboard has a motionless
  cursor and is not away. The pet would then roam around them while they type —
  which is `anti-goal` number one, arrived at by the cheap route.
- **Privacy, stated because the signal looks scary and is not:** the call
  reports *how long ago* the last input was. It reads no key codes, no mouse
  coordinates, and no content, and nothing is stored. It is the same class of
  information as a screensaver's idle timer.

**The Rust side returns a number and decides nothing**:
`input_idle_seconds() -> Option<f64>`, seconds since the last input event, or
`None` where it cannot be read. Every threshold lives in TypeScript, in the
pure module, where `pnpm test` can cover it — the same reason `locomotion.ts`
is pure. A platform with no implementation returns `None`, and `None` means
"treat the user as active", i.e. the feature degrades to today's behaviour
(pet parked at home) rather than to a guess.

API details, checked rather than recalled, because the plan's Rust step needs
them and a wrong constant would be a silent no-roam bug:

- **macOS.** `CGEventSourceSecondsSinceLastEventType(0 /* combinedSessionState */,
  0xFFFF_FFFF /* kCGAnyInputEventType */) -> f64`. `kCGAnyInputEventType` is a
  raw `UINT32_MAX`, valid only for the `CGEventSource` timing functions, and the
  value returned is plain elapsed seconds that grows while the user idles — no
  sentinel to special-case. Reachable as a two-line `extern "C"` declaration
  linked against the `CoreGraphics` framework (the shape `overlay.rs` already
  uses) or via the `core-graphics` crate; **no new dependency is required**.
- **Windows.** `GetLastInputInfo` + `LASTINPUTINFO { cbSize, dwTime }` +
  `GetTickCount`, i.e. `idle = GetTickCount() - dwTime`. Both live in the
  `windows` crate that is already a dependency — but behind features it does
  not currently enable: `Win32_UI_Input_KeyboardAndMouse` and
  `Win32_System_SystemInformation` must be added to the
  `[target.'cfg(windows)'.dependencies]` block. Two API caveats to code
  defensively against: `dwTime` is not guaranteed monotonic, so the subtraction
  is `saturating_sub` and a zero result must still be treated as "just now"
  rather than as a wrapped clock.

**Cost:** one `invoke` per second (`IDLE_POLL_MS = 1000`), against an idle
threshold of 15s. That is 60 IPC calls a minute on a webview that is already
compositing a fullscreen layer; the cursor-following path already polls at 60ms
while active, i.e. 17× this rate. Polled with `refetchIntervalInBackground`,
as the cursor hook does, because the stage window is unfocused by design and a
plain timer would be throttled.

**Threshold, my call as the single taste knob:** `AWAY_AFTER_S = 15`. Any
input at all resets it, and crossing it is what brings the pet back. There is
deliberately **no second threshold and no debounce**: one number is what a
human can actually tune by feel, and a pet that leaves the instant you twitch
the mouse is what the user described.

### 4.3 `halted` needs a target, not a position

§10.4 says the pet stops "where it is". The wander hook therefore holds its
current target across a `halted` span and generates nothing new; when the hot
tone clears, generation resumes from wherever the pet is standing. `halted` is
not "go home" — a pet that walks home the moment the machine gets hot is the
opposite of calm.

### 4.4 Busy freezes legs

Rows 3 and 4 are reached *while a leg is in flight* (a tool starts running
mid-walk). The pet must not keep gliding with the `working` pose on, so a leg
is **cancelled** when presence leaves `roaming`: the pending target is dropped
and the pet settles where it stands. Cheap, and it makes the pose and the
motion agree.

Where "where it stands" comes from is the one place this design needs a DOM
read. §5.2 keeps `from` as the previous *target*, which is a good proxy while
legs chain normally but wrong after a cancel — the pet is somewhere between its
last target and the one it just abandoned. So a cancel does one
`getBoundingClientRect()` on the rig and re-anchors `from` to the truth. One
synchronous read at a rare event, against a design that otherwise never has to
know where the pet is mid-transition; the alternative is a position the pet
never actually occupied, which the next leg would then walk from at the wrong
speed and in the wrong direction.

---

## 5. Legs — one speed, and a travelling state that lasts

### 5.1 The bug this refactor pays for

`travelling` is computed by comparing `target` against `previous.current`
(`locomotion.ts:43-46`), and `Pet.tsx:64-67` writes `previous.current = target`
in an effect *immediately after the render in which the target changed*. So
`travelling` is true for **one render per target change**, not for the duration
of the movement.

That is invisible today only because docked mode never has a target other than
`HOME_POINT`. It is already subtly wrong for `⌃⌥P`: the pet plays `run` for one
frame and then **glides to the pointer playing `idle`** for the remaining
500ms. Wander would make it the normal case — a multi-second cross-screen walk
with a static target, i.e. an idle pet sliding across the desktop.

So this increment replaces the derivation with a **leg**: the pet is
travelling from the instant its target changes until the interpolated walk has
had time to finish.

### 5.2 The leg model

```
useLegs(target, { reducedMotion }) → {
  travelling,        // true for the whole leg, not one render
  durationMs,        // feeds the rig's transition-duration
  facesLeft,         // by the target's delta, held across a leg
  renderedTarget,    // the target the rig should move to
}
```

- **`from` is the previous target, updated on every target change** — not a
  "last settled position". The builder check caught the difference, and it
  matters: under a settled-position rule a continuously moving pointer means the
  completion timeout is always still in the future, so `from` never advances,
  the measured distance grows without bound, and the duration pins at
  `MAX_LEG_MS` — a pet trailing seconds behind the cursor, which is the opposite
  of §5.3's promise and of the behaviour we are trying to improve.
- **`travelling` is a timer, not a comparison.** Each target change re-arms a
  timeout of `durationMs`; the pet counts as travelling until it fires with no
  further target change. This is the fix for §5.1: today's derivation is a
  one-render flag, and a timeout is the only form that survives a target that
  does not move.
- **`facesLeft` comes from `to.x - from.x` with a dead band**: it flips only
  when the horizontal delta exceeds `TRAVEL_EPSILON`, otherwise it holds the
  previous facing. This is the carry-forward's strobe item, closed cheaply: a
  sample that jitters by a few grid units cannot flip the mirror, but a genuine
  reversal still does.
- **CSS needs no help being interrupted.** When a new target arrives mid-leg the
  browser starts a fresh transition from the current computed value, so the
  visual side is self-correcting; TS only has to supply the duration and
  direction. This is why the design does not need a transition-aware position
  source — the one place it does need the real position is the cancel in §4.4,
  where it is a single `getBoundingClientRect()`.
- `durationMs = clamp(distance / PET_SPEED_PX_PER_S, MIN_LEG_MS, MAX_LEG_MS)`,
  with distance measured in CSS pixels against the window's width.
- **One speed, not one duration** — the user's original complaint was about
  motion that cannot be changed, and a fixed 500ms makes a 90px hop crawl while
  a 1200px crossing sprints. Constants, all in the pure module:
  `PET_SPEED_PX_PER_S = 320`, `MIN_LEG_MS = 120`, `MAX_LEG_MS = 4000`.
- A leg whose target stops changing (wander, `⌃⌥D`, an exit) ends on its own
  timeout; a leg cancelled by presence (§4.4) ends immediately and re-anchors
  `from` from the DOM.

### 5.3 What this changes about following

Following uses the same rule, which *replaces* the fixed `duration-500` on the
rig (`Pet.tsx:143`) that the carry-forward flags as uncalibrated. With a 60ms
poll (`CURSOR_POLL_INTERVAL_MS`), each follow sample is a short leg that
`MIN_LEG_MS = 120` floors, so the pet trails the pointer by roughly two samples
instead of a flat 500ms — tighter, and now tunable in px/s rather than by
picking a Tailwind duration class. The judgement is still a human eye's (§10),
but the knob now has a meaning.

### 5.4 One clamp, in one place

The rig's clamp hardcodes `72px` twice (`PET.tsx:161`, as
`PET_WIDTH / 2`) while the wander targets are in grid units. To stop those two
from drifting apart, the pure module exposes the safe box in grid units
(`wanderBox(windowWidth)`), derived from the same `PET_WIDTH / 2` the clamp
uses, and the rig takes the half-width as a CSS custom property rather than
recomputing it. One constant, two consumers.

---

## 6. The exit and the entrance

### 6.1 What `hidden` and `aside` share

Both run the same gesture: to the **nearer** side edge (`x < 500` → left, else
right; frozen at the moment the exit begins, so the pet does not turn around
mid-leg), then gone. Their difference is only what brings the pet back:

| | Trigger | Latched? | Comes back when |
|---|---|---|---|
| `aside` | The user is active (input within the last 15s) | No | The user goes quiet for 15s |
| `hidden` | `⌃⌥H` | Yes | `⌃⌥H` again |

The user's amendment — *"when it hidden it so to side and vanish"* — is what
makes these one gesture instead of two; the earlier reading (park visibly at
the side) is superseded.

### 6.2 The exit leg is a walk with the clamp lifted

The pet leaves the window by **walking to an out-of-range target** rather than
by a keyframe animation, because that reuses everything already working: the
run row plays, the leg machinery supplies the duration, `facesLeft` is right,
and there is no second animation system to keep in sync.

Mechanically:

- The exit target is a coordinate outside `0-1000`, far enough that the pet's
  box is fully clear of the window edge plus a few px of slack. `clampPoint`
  (`locomotion.ts:18`) must therefore be **bypassed** for these legs — it stays
  exactly as it is for every other caller, since its job (keep the *pointer*
  coordinate sane) is unchanged.
- The rig's `--x` clamp (`Pet.tsx:161`) is lifted for the exit leg only, via
  the state that already has to exist for the leg: settled → clamped,
  leaving → unclamped. The `--y` clamp stays: the pet leaves sideways, never
  vertically.
- `if (!cursorVisible) return null` (`Pet.tsx:92`) becomes a three-phase
  visibility machine, because the pet must keep rendering while it runs out.

**Visibility phases** (a hook, `usePetVisibility(wantVisible, reducedMotion)`):

```
in ──wantVisible false──▶ leaving ──leg done──▶ out   (renders nothing)
 ▲                             │                  │
 └────── leg done ── arriving ◀──wantVisible true──┘
```

`wantVisible = cursorVisible && presence !== "aside"` — the latch and the
auto-hide are separate inputs that produce one visibility bit, and the *latch
itself is never touched by the automatic behaviour*. That is what keeps
"auto-hide" and "stay hidden until I summon you" from fighting each other.

### 6.3 The failsafe, which is not optional

`leaving` and `arriving` end on a **timer derived from the leg's duration plus
slack**, and *not* on `animationend` / `transitionend`. Two reasons, both from
this run's own history:

- WebKit is the engine that ships here and has never executed this mechanism
  (carry-forward: every measurement was taken in Blink). A transition that
  silently does not fire would leave the pet frozen half-off-screen with no
  way back.
- The pet must never be *unrecoverably* invisible. Belt and braces: the phase
  machine always accepts `wantVisible === true` as a transition to `arriving`,
  from any phase including `out`, so `⌃⌥D` / `⌃⌥F` / `⌃⌥P` / `⌃⌥H` recover the
  pet even if the timer never fired.

### 6.4 The entrance

The mirror image: mount at the off-window coordinate with the clamp still
lifted, then on the next frame set the real target and restore the clamp, so
the transition carries the pet in. Ordering matters — the pet must render once
at the outside position before the target moves, or it will animate from
wherever the browser last painted. This is the fiddliest leg and the plan
should give it its own step.

Where does it come in *to*? Its presence target: home while parked, a fresh
wander target while roaming. So summoning an idle pet gives "runs in from the
edge, then starts exploring", which is the behaviour the user described.

---

## 7. Wander (base spec §13's open question, answered)

### 7.1 Target selection

Pure, in the presence module: `wanderTarget(from, windowWidth, random)`.

- `x` uniform over the clamp-safe box `[halfW, 1000 - halfW]` in grid units
  (§5.4), so the pet can reach either edge.
- `y` uniform over `WANDER_Y = [300, 980]`. The lower bound is not arbitrary:
  the rig anchors its **feet** on the coordinate, so the top of the window is
  already unreachable through the `--y` clamp — a target up there is a walk the
  pet performs on the spot (§5.4's noted cost). Excluding the band means the
  wander never generates a leg the clamp will silently eat.
- Short hops are rejected once and resampled: a target closer than
  `MIN_LEG_GRID = 150` to the current position reads as fidgeting rather than
  roaming. Resample once, then accept whatever comes back — the rejection is a
  bias, not an invariant, because an unbounded resample loop is the kind of
  thing that hangs on a narrow window.
- Uniform is deliberate over anything cleverer. The pet has no reason to prefer
  the middle, avoid the region it just left, or follow the user's attention,
  and every one of those rules is a tuning surface with no way to be judged
  except by watching it, which no agent in this run may do.

### 7.2 Dwell

`DWELL_MIN_MS = 2000`, `DWELL_MAX_MS = 6000`, uniform, timed from the end of
the leg (so the pet always stands still for a real beat). The dwell timer and
the leg timer are the two ways a roam step ends; both are cancelled on leaving
`roaming` (§4.4) and on unmount.

### 7.3 Walk speed

`PET_SPEED_PX_PER_S = 320` — about 4s to cross a 1280px window, 0.45s for a
short hop. **This is a starting value to be tuned by eye, not a measurement.**
The honest reason: matching the leg cycle to the ground covered needs the art's
stride length, and stride length is not recoverable from the sheet. The two
visible failure modes to tune against are named in §10 so the human knows what
to look for — legs sliding on the ground if it is too slow, an implausible
scurry if it is too fast.

### 7.4 Reduced motion

Base spec §10.5 already rules this: no roaming, no walk, one deliberate jump on
a mode change. Presence implements it as row 5, `useLegs` returns
`durationMs: 0`, and the visibility machine jumps straight to `out` / `in`
without the leaving and arriving legs. So under reduced motion the pet is
either at its target or absent, never in between — which is the whole point of
the preference, and is *not* the same as the global `animation: none` rule the
base spec already opts the pet out of.

### 7.5 What the user's `⌃⌥D` means now

`⌃⌥D` already means "dock: leave following/pinned, come home" (`store.ts:103`,
wired at `lib.rs:24`). With wander, the useful reading is **"come here now"**,
not "stop roaming forever": it sets the current target to `HOME_POINT` and
restarts the dwell, so the pet returns home, waits a beat, and resumes
wandering. No new state, no new key, and no latched mode that a user would have
to know how to leave.

---

## 8. The panel's side flip becomes live — and its input changes

Phase 3 specified the flip and could not reach it; wander makes it structural,
because the pet now spends real time within 324px of an edge with the panel
mounted.

The carry-forward says the fix is to key the side off the pet's **rendered**
position rather than `target`. The rendered position is not readable in TS
while CSS owns the interpolation, so the implementable form of that rule is:

> **Decide the side from the settled position, and hold the decision while a
> leg is in flight.**

```
resolvePanelSide(renderedTargetX, travelling, previousSide)
  → travelling ? previousSide : renderedTargetX > PANEL_FLIP_X
```

This is exactly equivalent to the rendered position at both ends of a leg (when
`travelling` is false the pet *is* at its target) and is never wrong in the
middle, because mid-leg the pet is far from both edges, where either side fits.
It also fixes the case already on the manual checklist: a `⌃⌥D` return from the
right keeps the right-side panel while the pet crosses in, instead of mounting
a panel 180px past the window edge for the first ~100ms.

`PANEL_FLIP_X = 600` keeps its value; it is the threshold that puts the pet's
right edge plus a 240px panel plus 12px inside a 1280px window (the arithmetic
is in `Pet.tsx:107-116`).

### 8.1 The panel when the pet is away — a bug the builder check caught

The panel is a child of the pet's rig and the pet is its only carrier
(`Pet.tsx:186-194`), so the automatic `aside` slides the stats readout off the
nearer edge with the pet. Taken literally that means **the HUD is gone 15
seconds into any active session, including the whole of a gaming session** —
which is the one thing the app exists to do (base spec §1). The design as first
written never said this; it is now a decision rather than a consequence.

**Ruling: the panel gets a second anchor.** While the pet is visible it rides
the pet, exactly as shipped. While the pet is away on the *automatic* rule
(`aside`), the panel docks to the window's **top-right corner**, 16px in from
each edge, and stays visible. The pet's own wander never puts it in that corner
while the user is idle, because the panel returns to the pet the moment the pet
does.

- The switch happens as soon as the visibility phase leaves `in` (§6.2) — not
  after the exit leg — so no panel ever travels out of the window. This also
  answers §10's open question about `leaving`/`arriving`.
- **`⌃⌥H` is the exception, deliberately: it takes the panel with it.** That is
  today's behaviour, where the latch makes `Pet` return null and the whole rig
  goes with it, and it is the user's way to clear the screen entirely. So the
  two absences mean different things: `aside` is "don't distract me, but keep my
  stats"; `hidden` is "get off my screen".
- In `following` and `pinned` the panel still hides entirely — phase 3's ruling
  stands, since a panel glued to the cursor covers the thing being pointed at.

**Recorded gap, not closed here:** there is now no key that hides the *stats*
alone. That is not a regression — before this branch the stats lived in their
own always-visible overlay window and `⌃⌥H` toggled only the pointer — but with
the panel at 240px and sometimes corner-docked, a stats-only toggle is a
reasonable follow-on. It is not in this increment because it is a new hotkey
binding and a new store bit, not a consequence of the pet's behaviour.

---

## 9. The bubble rides the pet

Today the bubble is anchored to the **screen**: `SpeechBubble.tsx:24-27` puts a
pinned bubble at `left-(--x) top-(--y) translate-x-6 translate-y-6` — offset
6px right and *down* from the pet's feet-anchored coordinate, i.e. on top of
the pet — and a non-pinned bubble at `bottom-28 left-1/2`, the bottom centre of
the window. The user's first complaint is that the pinned case lands on the
pet's face.

Change: **the bubble becomes part of the pet's rig** and is positioned above
its head, so it cannot cover the pet by construction and it travels with it
(it already reads `--x`/`--y` for the pinned case, so this is a smaller change
than it sounds).

- Lift `--x` and `--y` from the rig onto a full-viewport wrapper that owns the
  coordinate; the rig and the bubble are both children and both read it. The
  wrapper is `pointer-events-none` (inherited today).
- The bubble sits above the sprite's box (`bottom-full` plus a gap), centred on
  the pet, and clamped horizontally so it stays inside the window:
  `left: clamp(8px, calc(var(--x) - 130px), calc(100% - 268px))` for a 260px
  bubble with an 8px gutter each side. `--x` is already a length
  (`clamp(72px, x%, ...)`), so this composes.
- **The bubble has its own visibility bit, and it is not the pet's.** A message
  must never be lost to the pet's absence — the builder check's fifth finding.
  Today the bubble is rendered by `Assistant`, outside the pet, so it shows even
  when `⌃⌥H` has removed the pet; moving it into the rig *without* a separate bit
  would silently delete that, and the latch is absolute (§4 row 1), so an answer
  arriving while the pet is latched away would be invisible.
  The rule is therefore: the bubble renders whenever there is a message,
  **anchored above the pet when the pet is on screen *and the message fits there*, and at the window's
  bottom-centre otherwise** — the second anchor being exactly where the
  non-pinned bubble sits today. Whether it fits is measured rather than assumed: the room above the
  head is zero at the pet's highest reachable position, so the first half is a comparison the bubble
  makes against its own height (§14, which also records the one band where neither anchor clears the
  pet). No behaviour is removed.
  One consequence worth stating: a pending confirmation is *also* asked by
  `ConfirmAction`, which is a separate always-visible surface, so the answer to
  "does hiding the pet hide the question?" is no.
- It keeps `role="status"` and `BUBBLE_TTL_MS` unchanged. This is a
  repositioning, not a rework of the message lifecycle.

**Non-goal, recorded because it is the obvious next thought:** the bubble still
does not fade or shrink near the top of the screen, and this design adds no second
*style* rule for that band.

**Its stated reason was wrong, and the build does not rely on it (§14).** The
original parenthetical here read that "the pet's `y` clamp already keeps its feet
156px down, so a bubble above the head is on screen at the pet's highest reachable
position". The first half is true and the conclusion does not follow: the clamp floors
the pet's **feet**, so at that position the pet's **head** sits at 0 — the window's
top edge — and the room above it is zero. The anchor this section specifies puts the
bubble's bottom edge 8px above that head, i.e. at −8px, which is the **entire message
off screen at every message length**, not merely a long one. The shipped bubble
therefore measures its own height and picks between this section's two anchors instead
of assuming the first one fits. That change, its residual and its evidence are §14.

---

## 10. What's left to the builder

- Exact `calc()` for the exit/entrance coordinate, and the two-frame ordering
  of the entrance (§6.4).
- Whether the visibility phases live in one hook or inside `Pet.tsx`;
  `usePetVisibility` is the shape this document assumes.
- The `transition-timing-function` for legs. The rig uses `ease-out` today;
  a walk that both starts and stops should probably ease both ways, and it is
  one class. Unverifiable without eyes, so it is a taste call.
- Where the corner-docked panel's 16px margin and top-right position live —
  inline constants beside the existing `w-[240px]`, or hoisted next to
  `PANEL_FLIP_X`. Either is fine; they are the same kind of number.
- Test shape for the new hooks. The *pure* module (presence, wanderTarget,
  legDuration, resolvePanelSide) is directly testable and should be tested hard;
  the hooks need a renderer that this repo's node-environment suite does not
  have, so their evidence is the manual checklist, and the plan should say so
  rather than imply coverage.

**Human-judgement items** the plan must add to the acceptance checklist:

1. **Summon while busy.** With the keyboard in use, press `⌃⌥H` twice: the pet
   must come in and *stay* for its hold (§4.1), not flash and leave. This is the
   bug the check caught and the one a regression would restore.
2. **Foot-slide.** Do the legs match the ground at `PET_SPEED_PX_PER_S = 320`?
   The knob is one number.
3. **Follow feel.** Tighter than before by design (§5.3) — does it still read
   as following rather than snapping?
4. **The exit.** Does the pet read as *running away* rather than being
   culled? This is the first time it is allowed outside the window.
5. **`AWAY_AFTER_S = 15`.** Too twitchy, or does the pet hang around while you
   read?
6. **The panel's two homes.** Stats stay visible and legible in the top-right
   corner while the pet is away, and return to the pet when it does — and
   `⌃⌥H` still clears both.
7. **The bubble** at the pet's leftmost and rightmost reachable positions, with
   a long message — off the face, inside the window — and once with the pet
   latched away, where it should appear at the window's bottom-centre.

   **This item carries the premise §9 has since dropped, and the shipped rule does not rely on it (§14).** It
   asks for a *long* message at the pet's leftmost and rightmost positions and expects it "off the face,
   inside the window", but it fixes no *height*, and both halves of that expectation move with the height: at
   the pet's highest reachable positions there is no vertical placement that keeps a message this tall clear
   of the pet, which is §14's residual band, and a pointer near the top of the window sends even a short
   message to the window anchor rather than above the head. §9's rewritten rule above (`:612-618`) is the
   authority, not this item's assumption: the anchor is the bubble's own fit test, so the first half is "off
   the face *when the message fits there*", and the manual checklist's item 6 pins the height its own
   criterion needs for the second half. The latched-away half is unaffected — the window anchor is exactly
   what it asks for there.

---

## 11. Risks

| Risk | Note |
|---|---|
| **A pet that never comes back** | The exit is the first escape from the clamp. Mitigated by the timer-plus-explicit-gesture recovery (§6.3). It is the one failure that is worse than the feature not existing, so the checklist tests it first. |
| **Platform gap in idle detection** | macOS and Windows are implementable cheaply; anything else returns `None` and gets today's behaviour. Stated rather than papered over: on such a platform the pet never roams automatically and never steps aside, but `⌃⌥H` still works, because that path needs no idle signal. |
| **The 1Hz poll in an unfocused webview** | `refetchIntervalInBackground` is the existing answer (`useAssistant.ts:26`). If it still throttles, the symptom is a late `aside`, never a wrong one. |
| **WebKit has never executed any of this** | The leg machinery (transition duration, the clamp lift, the phase timers) is new mechanism on an engine this run cannot test (§6.3). Manual checklist items 3 and 5 are the first execution anywhere. |
| **A hot machine and an active user disagree** | Ruled in §4 as my call, reversible by swapping two rows of one function. |
| **The summon key is itself input** | The check's first finding, fixed by row 7 (§4.1). Whoever later simplifies the table by dropping the explicit-gesture row restores a feature that visibly does not work — the pet flashes in and leaves. Worth a comment at the row, not just a document. |
| **The panel's second home is new, visible behaviour** | `aside` keeps the stats and `hidden` removes them (§8.1). A reader who expects the whole rig to vanish with the pet will report the corner panel as a bug; the checklist says what to expect instead. |
| **Interaction with the assistant's own `cursorVisible` writes** | `pointAt`, `dock` and `toggleFollowMouse` all set `cursorVisible: true` (`store.ts:88-115`). That is now *load-bearing* for "the pet appears when it has something for you", and it means the store's existing side effects must be preserved deliberately rather than removed as noise. |
| **Two new timers per roam step** | Dwell and leg timers must be cleared on presence change and unmount, or a leg fires after the pet has moved on. Same class as the existing `talkTimerRef` handling. |

---

## 12. Code-change map

| File | Change |
|---|---|
| `src-tauri/src/idle.rs` | **New.** `input_idle_seconds() -> Option<f64>`; macOS and Windows implementations, `None` elsewhere. |
| `src-tauri/Cargo.toml` | Two features added to the existing `cfg(windows)` `windows` dependency (§4.2); nothing new on macOS. |
| `src-tauri/src/lib.rs` | Register the command; no new shortcut. |
| `src/lib/tauri.ts` | `fetchInputIdleSeconds()`. |
| `src/features/pet/presence.ts` | **New, pure.** `resolvePresence`, `wanderTarget`, `legDurationMs`, `resolvePanelSide`, and every constant in this document. |
| `src/features/pet/presence.test.ts` | **New.** Precedence order, wander box bounds, leg duration clamp, panel side hold. |
| `src/features/pet/useLegs.ts` | **New.** Leg state: `travelling`, `durationMs`, `facesLeft`, `renderedTarget`. Replaces the `previous`/`travelling` derivation in `Pet.tsx:40-67` and `locomotion.ts:43-46`'s travelling output. |
| `src/features/pet/usePetVisibility.ts` | **New.** The `in / leaving / out / arriving` machine (§6.2). |
| `src/features/pet/useWander.ts` | **New.** Dwell + target generation, driven by `presence === "roaming"`. |
| `src/features/pet/useInputIdle.ts` | **New.** The 1Hz poll. |
| `src/features/pet/Pet.tsx` | The coordinate wrapper (§9); conditional clamp; panel side via `resolvePanelSide` and the panel's second anchor (§8.1); visibility phases replace `if (!cursorVisible) return null`; the bubble as a rig child. |
| `src/features/assistant/store.ts` | One new field, `requestedAt: number \| null`, stamped by `toggleCursorVisible`, `dock`, `pointAt` and `toggleFollowMouse` (§4.1). |
| `src/features/assistant/SpeechBubble.tsx` | Re-anchored above the pet and clamped to the window, with the window's bottom-centre as its fallback anchor when the pet is away (§9). Rendered by `Pet`, not by `Assistant`. |
| `src/features/assistant/Assistant.tsx` | Drops its `<SpeechBubble />` render. |

**Unchanged, deliberately:** the manifest and the art pipeline; `pet.json`;
every hotkey binding and its event name; `resolvePetAnimation`'s ladder
(presence decides *where* the pet is, the ladder decides *what it plays* —
`halted` and `parked` need no new rung); `locomotion.ts`'s pinned/following
resolution.

---

## 13. The builder check, and what it changed

A fresh agent read the first version of this document cold and was asked only
what it would still have to guess. It found five things; all five are fixed
above rather than filed, and they are recorded here because two of them were
behavioural bugs, not gaps in exposition.

| Its question | Ruling |
|---|---|
| **An explicit gesture is itself input, so `⌃⌥H` and `⌃⌥D` are no-ops** — the pet flashes in and leaves (§4.1) | Fixed: the explicit-gesture hold, row 7. The most serious finding; without it the feature's only control does nothing. |
| **`null` idle is routed two ways** — the table roams where the prose parks, and `undefined` does the same on every launch (§4 row 2) | Fixed: unknown gets its own row and parks. |
| **§5.2 and §5.3 describe incompatible leg lifecycles**, and the settled-position rule makes a continuously moving pointer pin the duration at the maximum (§5.2) | Fixed: `from` is the previous target; the cancel case re-anchors from the DOM (§4.4). |
| **The automatic `aside` slides the stats panel off the screen** (§8.1) | Fixed: the panel's second anchor, with `⌃⌥H` still clearing everything. |
| **The latch would silence the answer bubble**, which today shows independently of the pet (§9) | Fixed: the bubble keeps its own visibility bit and a fallback anchor. |

Two of these are worth a sentence of their own for whoever plans from this:

- **The first finding is a class, not an incident.** Every signal this design
  reads is a signal the pet's own control *writes*: the hotkey that summons the
  pet is also the input event that tells the pet the user is busy. Any future
  rule keyed on "is the user doing something" has to answer the same question —
  what does our own gesture mean to it? — and the answer here is the hold
  window.
- **The fourth is the only one that is a product decision rather than a
  correctness fix.** Everything else had a right answer visible from the code;
  whether the stats survive the pet's absence is a judgement about what the app
  is for, and the ruling leans on the base spec's own framing (§1: live stats
  over a game) rather than on anything the user said.

---

## 14. Implemented, and what the build changed

Approved and implemented on 2026-10-17, on `feat/sprite-pet-overlay`, as the eight tasks of
`2026-10-17-pet-presence-and-wander.md`. The manual acceptance checklist those tasks deferred their
visual verification into is that plan's `## Manual acceptance checklist`, and it is the pointer this
status line exists to give.

**Everything in this document was implemented as written except in three places, all recorded below: §9's
non-goal, which was overridden because its stated premise is false; §6.1's "nearer side edge", which is not
honoured mid-leg; and §8's held panel side, which is safe only in the middle of a leg.** That is stated rather
than implied, because a reader cannot otherwise tell "implemented exactly" from "this document was never
revisited". Each departure, its residual and the shape of its evidence follow; the §6.1 and §8 ones are bounded
in the same way as the first, each with its own number.

### The override: the bubble's anchor is a measurement, not an assumption

§9's non-goal reasoned that no clamp was needed because the pet's `y` clamp keeps its feet 156px down,
"so a bubble above the head is on screen at the pet's highest reachable position". The clamp floors
`--y`, and `--y` is the pet's **feet** — so at the highest reachable position the *head* sits at 0,
the window's top edge, and the room above it is exactly zero. §9's anchor places the bubble's bottom
edge 8px above that head, i.e. at −8px, which puts the whole message off screen at *every* message
length (an empty band is empty whatever is placed in it), not only at long ones. The premise was
therefore false in the direction that mattered, and the non-goal's conclusion was unsafe.

The shipped behaviour measures the bubble's own box and chooses between §9's two anchors: above the
head when the room there can hold it, the window's bottom-centre when it cannot. The comparison counts
the bounce's quarter (`BOUNCE_LIFT_RATIO`), because a transform is invisible to layout and a bubble
placed flush with the available room would spend its three talking seconds with its top quarter past
the window's edge. The measurement is the bubble's own, taken in a layout effect on the element it is
about to place and re-read per message, so no message is drawn at one anchor and then seen to jump to
the other.

This is a deviation from the design and it is recorded as one: the *rule* §9 states for the bubble — above
the head, and never covering the pet — is unchanged, and what changed is how the bubble decides it can
honour the first half. Both halves carry §9's own qualifications rather than a bare restatement: the first
is "above the head *when the message fits there*", and the second is qualified by the residual below, which
concedes the one band where the pet can be covered.

### The residual, with its number — and the unit it is in

The window anchor keeps the message whole and inside the window, which is §9's stated priority. It is
not guaranteed to keep the message clear of the *pet*.

**Read the fit test's own unit before the numbers**, because a factor of 1.25 lives in it and quoting
the wrong one understates the band by that factor. The shipped comparison is verbatim
(`SpeechBubble.tsx:150`):

```ts
height * (1 + BOUNCE_LIFT_RATIO) + BUBBLE_GAP_PX <= headroom     // BOUNCE_LIFT_RATIO = 0.25
```

So the compared quantity is the message's text height **lifted by the bounce's quarter**. Write
`h_b` for the message's text height — what "lines" converts to — and `h_l = 1.25 · h_b` for the lifted
height the code compares, and let `headroom` be the room above the pet's head
(`0 ≤ headroom ≤ H − 156`, `H` the window's height in px):

| demand | bound, lifted units (`h_l`) | bound, text height (`h_b`) |
|---|---|---|
| the pet anchor fits above the head | `h_l ≤ headroom − 8` | `h_b ≤ (headroom − 8) / 1.25` |
| the window anchor is clear of the pet | `h_l ≤ H − 268 − headroom` | `h_b ≤ (H − 268 − headroom) / 1.25` |
| **no vertical placement exists at all** | `h_l > max(headroom − 8, H − 268 − headroom)` | `h_b > max(headroom − 8, H − 268 − headroom) / 1.25` |

The shipped rule covers the pet wherever the two demands do not meet, and they meet at

```
min over headroom of max(headroom − 8, H − 268 − headroom) = (H − 276) / 2
                                                   at  headroom = (H − 260) / 2
```

which is **278px at `headroom = 286`** on this machine's 832px-tall window. **That 278px is in lifted
units** — it is the quantity the fit test compares — and the same threshold in the message's actual
text height is `(H − 276) / 2.5` = **222px, roughly 10.5 lines or ~57 words** at `w-[260px]` with
`text-sm` and `leading-snug` (19.25px per line, 20px of `py-2.5`). 278 = 1.25 × 222.4; the smaller
number is the one that describes a message, and it is the one to quote.

**A message taller than that, with the pet standing about 442px down, can be laid over the pet by the
window anchor, because no vertical position exists there at all**: 442px is the *feet* — the coordinate a
tester reads, and the one a pointer sets — and the head is one pet-height (156px) above them, so the case is
`headroom = 286`, the value the two demands meet at below. The two bands a box this wide could occupy are what
the pet leaves above and below it, and both are shorter than the message. A third vertical position below the
pet's feet was considered and rejected — it wins only in a band about 5.4 lines tall and narrows the failure
rather than closing it. Beyond `H − 112` = 720px tall (~36 lines, ~190 words) the window anchor itself pokes
past the top edge, and beyond 832px nothing can be wholly on screen.

**This is a known limitation of the shipped design, not an open bug**, and it is bounded and
reproducible rather than vague. The one complete fix is **horizontal**: placing the bubble *beside* the
pet, where a 1280px window has room (260px bubble, 144px pet). Nothing structural blocks it — `--x` is
already published on the coordinate wrapper and the bubble's own clamp already reads it — so the change
needs only a decision about **which side**, plus the placement rule §9 does not currently define (a
side rule needs its own fit test and a fallback for when neither side has room). It changes what the
bubble *is* (an attached speech balloon rather than a message area), so it belongs to a future decision
rather than to this increment.

### The second departure: §6.1's "nearer side edge" is not honoured mid-leg

§6.1 promises that `hidden` and `aside` run the pet to the **nearer** side edge, and §5.2 promises
**one** speed. Neither survives an interruption in the middle of a leg, and this is the same class of
limitation as the bubble's: the model cannot read where the pet is painted.

The exit's side, its target and its duration are all computed from `legs.origin`, which is
`frozen ?? leg.armedFor` — **a target, not the painted position**. Mid-leg it is the leg's
*destination*, so:

- the pet can leave by the edge nearer its **destination**, which for a pet picked up far into a long
  leg is **possibly the farther edge** — against §6.1's "nearer side edge";
- the declared duration is measured from that destination, so interrupting a leg the pet is walking
  *toward* makes it **sprint**: worst case **≈8× `PET_SPEED_PX_PER_S`** (pet painted at `x = 56`, leg
  target `x = 944`; 524ms declared against a true 4075ms walk).

Both are consequences of the origin rule §5.2 and §6.2 require — it is what makes the run's transition
duration and the phase timer the same arithmetic on the same two points, which is what keeps the pet
from vanishing mid-window — and both are **accepted and bounded rather than fixed** (Finding K). The
one place that could know the painted position is a DOM read per leg, and the design spends its single
read on §4.4's cancel instead. The complete fix would be that read, or a position source the browser
owns; neither is in this increment, and the symptom is a run that starts from the wrong place, not a
pet that is lost.

What *is* guaranteed, and what the checklist tests, is that the run and the phase timer agree: the pet
completes the run it declares and is not culled mid-window, in either direction. The edge and the speed
are the recorded residual, not a pass criterion.

### The third departure: §8's held panel side is safe in the middle of a leg, not at its ends

§8 justifies holding the panel's side through a leg with the assertion that "mid-leg the pet is far from both
edges, where either side fits". That is true of a leg that stays in the middle of the window and **false of a
full crossing**, because "fits" is a fact about the *painted* position and the held side is not.

The two conditions, with `W = 1280` (this machine's window), a `w-[240px]` panel plus its `mr-3`/`ml-3` 12px
margin, and `PET_WIDTH / 2 = 72px` of clearance for the pet's own box at the other end:

- the panel fits on the pet's **left** while `x ≥ 324px` — **253 grid**;
- it fits on the pet's **right** while `x ≤ 956px` — **747 grid**.

`wanderTarget` draws from the safe box, which on this window runs from `x = 56` to `x = 944` grid, so a leg
from `x = 944` to `x = 56` is a draw it can produce — and it needs the left side at its start and the right
side at its end, because at `x = 944` only the left fits and at `x = 56` only the right does. **No single side
fits both ends of a full crossing.**

Held, as §8 holds it, the panel is therefore still on the pet's left as the pet arrives at the left of the
window: it hangs progressively past the window's left edge over the leg's **last ~22% of distance** (from
`x = 253` grid to the target), and is **entirely off screen** for its final ~1% (`x ≤ 66` grid, where the
panel's right edge crosses the window's edge at 0). Because a leg's transition is `ease-out`, that tail takes
far longer than its share of the distance: on a full crossing the overhang lasts **about 1.45s of the leg's
3.55s** — the entirely-off-screen part being its last ~0.3s — and it snaps to the correct side when the leg
settles and `travelling` falls false.

**It is not fixed, and no *side rule* of the kind §8 defines can avoid it.** The window has a wide middle
where both sides fit (`253 ≤ x ≤ 747` grid), so a flip anywhere in there is safe, and the only rule that
avoids the overhang entirely is a flip timed to the pet's *painted* crossing of `x = 253`. That is exactly the
quantity TS cannot read while CSS owns the interpolation — the constraint §5.2 already states, and the reason
§6.1's departure exists at all — so such a flip is a schedule computed from a guessed easing: a heuristic, and
a visible mid-leg jump taken on that guess. The alternatives are worse rather than better: computing the side
from the leg's **target** moves the same overhang to the leg's *start* — keyed off the target `x = 56` the
panel would be on the pet's right for the whole walk, hanging off the right edge through its first ~22% of
distance and by as much as **252px** at the leg's first frame, `x = 944` — and clamping the panel into the
window instead of holding it to the pet puts it over the pet, which is the one thing §9 forbids for the bubble
and §8 exists to prevent for the panel. Holding the side keeps the panel attached and the overhang bounded to
the tail of a crossing, so it is **accepted and recorded rather than fixed**.

The checklist states it as a limitation too (its closing note, and the third recorded limitation there) so a
tester who meets it in ordinary roaming does not file it as a regression; it is not a pass criterion.

### The shape of this evidence

**None of the layout in §9, §8.1 or §6.2 has automated coverage, and none can have any here.** The
suite is `environment: "node"` with no renderer and no testing library, so `presence.ts` — the pure
half of this increment — is covered hard, and the rendering half is not covered at all: nothing
asserts that the bubble fits above the pet, that the window anchor is chosen when it does not, that a
switch of anchors is a cut rather than a slide, or that the panel takes its corner home. The plan's
manual acceptance checklist is therefore the increment's **only execution of this layout on the
shipping engine** — WebKit, which has run none of it before — and it, not the test suite, is where
these claims are settled. One consequence of §6.1's departure being a limitation rather than a bug: the
checklist states it as a limitation too, so a tester does not file the accepted residual as a defect.

