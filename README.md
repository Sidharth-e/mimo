# mimo

A cross-platform game overlay: a transparent, click-through, always-on-top window that
shows live system stats over whatever is on screen.

Built on Tauri 2 + React.

## Keys

| Shortcut | Action |
| --- | --- |
| `⌃⌥P` (`Ctrl+Alt+P`) | Fly to the mouse and point there (stays put) |
| `⌃⌥F` (`Ctrl+Alt+F`) | Follow the mouse on/off |
| `⌃⌥D` (`Ctrl+Alt+D`) | Go home, docked at the bottom edge |
| `⌃⌥T` (`Ctrl+Alt+T`) | Talk test (bounces for 3 s) |
| `⌃⌥H` (`Ctrl+Alt+H`) | Hide / show the cursor |
| `⌥Space` (`Alt+Space`) | Wake up to talk / back to follow mode (`Esc` closes prompt) |
| `⌃⌥S` (`Ctrl+Alt+S`) | Stop using the computer immediately |
| `Ctrl+Shift+Q` | Quit |

`Ctrl+Shift+Q` exists because the app runs as a macOS *accessory*: no Dock icon, no menu
bar, and no window chrome, so there is no other way to close it. The overlay is
click-through by default, so mouse input goes to the game underneath it.

## Agent harness

The assistant's loop follows roso's *plan → act → verify* design (`src/features/assistant/`):

- **Plans first.** Multi-step goals get a short checklist from a planner call. The checklist is
  shown in the top-right agent panel and fed to the actor every turn. The actor ticks steps off
  with `complete_step` once a screenshot proves them.
- **Checks its work.** A final answer while plan steps are still unverified is sent back once,
  with a fresh screenshot.
- **Settles on screen stability, not sleeps.** After an action it waits until two consecutive
  screen thumbnails match (`wait_screen_stable`), up to 1.2 s, or 3.5 s for app and URL launches.
- **Catches loops.** It detects direct repeats and A-B oscillation. Scrolling, waiting and arrow
  keys get a longer leash. It also refuses to reopen a URL it just opened.
- **Tools:** look, zoom, move, click, drag, type, `paste_text` (fast, clipboard restored),
  press keys, scroll, open app or URL, wait, `read_clipboard`, point, `complete_step`.

The AI cursor glides along the same eased bezier arc as the real mouse (`GlidePath` in
`control.rs`, `glidePath` in `glide.ts`). It draws a comet trail, locks brackets onto the
target, ripples on clicks, and carries a live status chip. While the agent works, the pet
steps aside to a bottom corner and leaves the work to the cursor. It only crosses to the other
corner if the cursor needs its spot. Messages have a close button: hover the toast and click ×.

## Layout

```
src-tauri/
  src/lib.rs       Window setup, click-through toggle, hotkey registration
  src/overlay.rs   Per-platform "float above everything, fullscreen included"
  src/stats.rs     Background stats sampler + the system_stats command
  tauri.conf.json  The overlay window's declarative flags
src/
  App.tsx          The HUD
  App.css          Design tokens and styles
```

Everything that is identical on both platforms (`transparent`, `decorations: false`,
`alwaysOnTop`, `skipTaskbar`, `shadow: false`, `focus: false`) is declared in
`tauri.conf.json`. `overlay.rs` holds only what each OS does differently.

## Platform support

| | Windows | macOS |
| --- | --- | --- |
| Over borderless / windowed games | Yes | Yes |
| Over native fullscreen | Yes if borderless; no for exclusive fullscreen | Yes — fullscreen is a Space, and `FullScreenAuxiliary` handles it |
| Over exclusive-fullscreen games | No — needs DLL injection (anti-cheat risk) | Mostly N/A |
| FPS | Not implemented (see below) | Not available: no public API for another app's frame rate |
| CPU / RAM / temperature | Yes | Yes |

macOS needs `ActivationPolicy::Accessory` for this. Without it, a regular app's window is
generally *not* composited over another app's fullscreen Space, whatever collection
behaviour it sets.

## Status

Implemented: the overlay window, click-through + edit mode, the hotkeys, and a CPU / memory
/ temperature HUD that polls `system_stats` once a second.

Not implemented: **FPS.** On Windows this means a PresentMon sidecar, which is a
substantial piece of work on its own and cannot be built or tested from macOS. On macOS
there is no equivalent, so real FPS is Windows-only by necessity and should be gated behind
`#[cfg(windows)]` on the Rust side. The HUD's `metrics` column is where a third row would go.

## Notes

- **Temperature is a heuristic.** sysinfo's sensor list mixes real die temperatures with
  `tdev` deviation and `tcal` calibration readings, some of which are negative. `stats.rs`
  filters to a plausible band and reports the hottest survivor. That reliably lands on a
  die temperature, but it is not a calibrated reading. When nothing plausible is readable
  the HUD shows `—` rather than a fabricated number.
- **Pin the `windows` crate to Tauri's own version** (`cargo tree -i windows`, 0.62 as of
  Tauri 2.12). Tauri re-exports `windows::Win32::Foundation::HWND`, so a mismatched version
  produces two distinct `HWND` types and `overlay.rs` will not typecheck.
- **No `backdrop-filter`.** A transparent Tauri webview has the desktop outside its own
  compositing stack, so blurring the game behind the panel does not work. Legibility comes
  from the panel's own opacity. For real frosted glass, `window-vibrancy` applies a native
  `NSVisualEffectView` on macOS (already a transitive dependency of Tauri).
- **Test over a real fullscreen app on each OS.** Behaviour varies by game engine and macOS
  version.
- If the overlay misbehaves when switching Spaces on recent macOS, `tauri-nspanel` converts
  the window into a true non-activating `NSPanel` and is the most robust option. Its API
  changes between versions, so check its README.

## AI assistant

`Alt+Space` opens a prompt. The assistant (Ollama cloud, vision + tool calling) can look at the
screen, point at things with its own cursor, answer in a speech bubble, and, after you approve
each action in a dialog, click, type, press shortcuts, scroll and open URLs or apps.

Press `Alt+Space`; on first run the settings panel asks for your Ollama API key. The model is fixed
(`qwen3-vl:235b`, set in `agent.ts`). The key is stored in a user-only (0600) file in the app config dir, not the OS keychain (which re-prompted for your password on every dev rebuild);
the gear button reopens settings.

macOS needs **Screen Recording** (screenshots) and **Accessibility** (input control) granted to
the app. The overlay now covers the primary monitor and is click-through except while the prompt
or an approval dialog is open.

## Develop

```sh
pnpm install
pnpm tauri dev
```
