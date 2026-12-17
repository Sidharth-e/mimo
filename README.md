<div align="center">

<img src="docs/assets/mimo.gif" width="200" alt="mimo, a small pixel-art sea-spirit with wings and a fish tail, waving hello" />

# mimo

**A pixel-art desktop pet that can also use your computer for you.**

[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Rust](https://img.shields.io/badge/Rust-2024-CE422B?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)](#platform-support)
[![Status](https://img.shields.io/badge/status-experimental-orange)](#)

[Features](#features) · [Shortcuts](#keyboard-shortcuts) · [Getting started](#getting-started) · [How it works](#how-the-agent-works) · [Layout](#project-layout)

</div>

---

mimo is a small flying sea-spirit that lives in a transparent, click-through, always-on-top
overlay. It wanders, naps when you're away, and plays when you pet it. Press `Alt+Space` and
ask it to do something: it looks at the screen, plans the steps, and drives the mouse and
keyboard with its own AI cursor. It asks for your approval before every action.

> [!NOTE]
> mimo is early and experimental. It is developed and tested mainly on macOS. It builds on
> Windows, but some agent features (Accessibility tree, browser tabs) are macOS-only.

## Meet mimo

<div align="center">

| <img src="docs/assets/pose-idle.gif" width="120" alt="idle" /> | <img src="docs/assets/pose-fly.gif" width="120" alt="flying" /> | <img src="docs/assets/pose-thinking.gif" width="120" alt="thinking" /> | <img src="docs/assets/pose-working.gif" width="120" alt="working on a laptop" /> |
| :---: | :---: | :---: | :---: |
| **Idle** | **Flying** | **Thinking** | **Working** |
| <img src="docs/assets/pose-celebrate.gif" width="120" alt="celebrating" /> | <img src="docs/assets/pose-sleep.gif" width="120" alt="sleeping" /> | <img src="docs/assets/pose-petted.gif" width="120" alt="being petted" /> | <img src="docs/assets/pose-greet.gif" width="120" alt="waving" /> |
| **Celebrate** | **Sleep** | **Petted** | **Greet** |

</div>

## Features

- 🐾 **Desktop pet.** 17 hand-generated pixel-art animations (idle, fly, sleep, greet, play,
  celebrate, thinking…). It notices when you go idle, wanders around, follows the mouse on
  request, and respects *reduce motion*.
- 🤖 **Computer-use agent.** Vision + tool calling over [Ollama Cloud](https://ollama.com). It can
  look, zoom, point, click, drag, type, paste, scroll, press shortcuts, open apps and URLs,
  read page or window text, fetch URLs, do math, and save text files.
- 🧭 **Plan → act → verify loop.** A planner writes a checklist. An actor works through it, and a
  judge checks the screenshot before the agent says it's done. A recovery step steps in when
  the agent gets stuck.
- 🛑 **You stay in control.** Every input action goes through an approval dialog. `Ctrl+Alt+S`
  stops the agent at once.
- 🪟 **Overlay that stays out of the way.** No Dock icon, no window chrome, click-through except
  when a prompt or dialog is open, and visible over fullscreen apps.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt+Space` (or `Ctrl+Alt+Space`) | Open the prompt / back to follow mode (`Esc` closes it) |
| `Ctrl+Alt+S` | **Stop** all agent actions immediately |
| `Ctrl+Alt+P` | Fly to the mouse and point there |
| `Ctrl+Alt+F` | Toggle follow-the-mouse |
| `Ctrl+Alt+D` | Go home (docked at the bottom edge) |
| `Ctrl+Alt+H` | Hide / show the AI cursor |
| `Ctrl+Alt+T` | Talk test (bounces for 3 s) |
| `Ctrl+Shift+Q` | Quit |

On macOS, `Ctrl` is `⌃` and `Alt` is `⌥`. mimo runs as an *accessory* app with no Dock icon
and no menu bar, so `Ctrl+Shift+Q` is the way to quit it.

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org) 20+ and [pnpm](https://pnpm.io)
- [Rust](https://rustup.rs) (stable) and the
  [Tauri 2 system prerequisites](https://tauri.app/start/prerequisites/) for your OS
- An [Ollama](https://ollama.com) account with an API key (cloud models)

### Run

```sh
git clone https://github.com/Sidharth-e/mimo.git
cd mimo
pnpm install
pnpm tauri dev
```

On first launch, press `Alt+Space`. The settings panel asks for your Ollama API key. mimo
stores it in a user-only (`0600`) file in the app config directory, not in the OS keychain:
unsigned dev builds get a new signature on every rebuild, so the keychain asked for your
password on every launch. The gear button reopens settings.

### macOS permissions

Grant both to the app (or to your terminal while running `pnpm tauri dev`) in
**System Settings → Privacy & Security**:

- **Screen Recording**, so the agent can take screenshots
- **Accessibility**, so the agent can control the mouse and keyboard and read UI elements

### Build

```sh
pnpm tauri build
```

### Test

```sh
pnpm test        # Vitest unit tests (agent harness, pet state machine, hit testing…)
```

## How the agent works

The loop lives in [`src/features/assistant/`](src/features/assistant). Each stage runs on a
model suited to it (`ROLE_MODELS` in `roles.ts`):

| Role | Job |
| --- | --- |
| **Planner** | Breaks the goal into a short checklist, shown in the agent panel |
| **Actor** | Sees the screen every turn and calls tools. Ticks steps off with `complete_step` |
| **Judge** | Checks a fresh screenshot when the actor claims the goal is done |
| **Recovery** | Diagnoses a stuck run and rewrites the remaining plan |
| **Generator** | Writes the final reply shown in the speech bubble |

Other details:

- **Waits for the screen to settle instead of sleeping.** After each action it waits until two
  consecutive screen thumbnails match. The limit is 1.2 s, or 3.5 s after opening an app or URL.
- **Catches loops.** It detects direct repeats and A-B oscillation, and won't reopen a URL it
  just opened.
- **Reads the UI without pixels.** On macOS it reads the Accessibility tree (`ax.rs`), so it
  can click a control by its element instead of guessing coordinates from a screenshot.
- **AI cursor.** Glides along the same eased bezier arc as the real mouse, with a comet trail,
  target brackets, click ripples and a live status chip. While the agent works, the pet moves
  aside to a corner.

## Project layout

```
src/
  features/assistant/   Agent loop, tools, roles, UI (prompt bar, agent panel, AI cursor, dialogs)
  features/pet/         Pet sprite, animation state machine, locomotion, idle detection
  features/hud/         System-stats HUD components (not currently mounted)
  lib/                  Ollama API client, zod schemas, Tauri bindings, hit testing
  assets/pets/mimo/     Generated spritesheet + manifest
src-tauri/src/
  lib.rs                Window setup, click-through, global shortcuts
  overlay.rs            Per-platform "float above everything, fullscreen included"
  assistant.rs          Screenshots and screen-stability checks
  control.rs            Mouse/keyboard input (enigo) and glide paths
  ax.rs                 macOS Accessibility tree reader
  browser.rs            Frontmost browser tabs via AppleScript (fixed allow-list)
  idle.rs               Seconds since last user input (no content read)
  credentials.rs        API key storage
  stats.rs              CPU / memory / temperature sampler
scripts/pet/            Sprite-sheet builder and source frames
```

### Pet art

The pet was generated with [PixelLab](https://pixellab.ai). `spritesheet.webp` and `pet.json`
are build outputs. Edit `ANIMATIONS` in `scripts/pet/build_sheet.py` and run
`python3 scripts/pet/build_sheet.py` (needs Pillow). The README art in `docs/assets/` comes
from the same frames: `python3 scripts/pet/build_readme_art.py`. See
[`src/assets/pets/mimo/README.md`](src/assets/pets/mimo/README.md).

## Platform support

| | macOS | Windows |
| --- | --- | --- |
| Overlay over windowed / borderless apps | ✅ | ✅ |
| Overlay over native fullscreen | ✅ (`FullScreenAuxiliary`) | ✅ if borderless; ❌ exclusive fullscreen |
| Pet, prompt, screenshots, input control | ✅ | ✅ |
| Accessibility-tree element reading | ✅ | ❌ |
| Browser tab info | ✅ | ❌ |

## Developer notes

<details>
<summary>Platform quirks worth knowing before you change the overlay</summary>

- **macOS needs `ActivationPolicy::Accessory`.** Without it, a regular app's window is generally
  not composited over another app's fullscreen Space.
- **Pin the `windows` crate to Tauri's version** (`cargo tree -i windows`; 0.62 for Tauri 2.12).
  Tauri re-exports `HWND`, so a mismatched version produces two `HWND` types and `overlay.rs`
  won't typecheck.
- **No `backdrop-filter`.** A transparent webview can't blur what's behind its window. Use
  `window-vibrancy` if you need real frosted glass.
- If the overlay misbehaves when switching Spaces on recent macOS, consider `tauri-nspanel`,
  which turns the window into a real non-activating `NSPanel`.

</details>

## Privacy

Screenshots and your prompts go to Ollama Cloud for the model to read. mimo doesn't send them
anywhere else. The idle detector reads only *how long ago* you last gave input, never keys or
cursor positions. Your API key never leaves your machine except in requests to Ollama.

---

<div align="center">
<img src="docs/assets/pose-sleep.gif" width="64" alt="mimo sleeping" />
<br />
<sub>Made with 🐚 and pixels by <a href="https://github.com/Sidharth-e">Sidharth E</a></sub>
</div>
