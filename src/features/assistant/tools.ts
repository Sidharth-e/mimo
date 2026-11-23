import { z } from "zod";
import {
  captureRegion,
  captureScreen,
  performAction,
  setInteractive,
  type OverlayAction,
} from "../../lib/tauri";
import { useAssistantStore, type ApprovalDecision, type PendingStep } from "./store";

const gridCoord = z.coerce.number().min(0).max(1000);

const pointSchema = z.object({ x: gridCoord, y: gridCoord });
const zoomSchema = pointSchema.extend({
  span: z.coerce.number().min(60).max(400).optional(),
});
const moveMouseSchema = pointSchema.extend({
  reason: z.string().optional(),
});
const clickSchema = pointSchema.extend({
  button: z.enum(["left", "right", "middle"]).optional(),
  double: z.boolean().optional(),
  clicks: z.coerce.number().int().min(1).max(3).optional(),
  reason: z.string().optional(),
  important: z.boolean().optional(),
});
const dragSchema = z.object({
  from_x: gridCoord,
  from_y: gridCoord,
  to_x: gridCoord,
  to_y: gridCoord,
  reason: z.string().optional(),
  important: z.boolean().optional(),
});
const typeTextSchema = z.object({
  text: z.string().max(2000),
  press_return: z.boolean().optional(),
  reason: z.string().optional(),
  important: z.boolean().optional(),
});
const pressKeysSchema = z.object({
  keys: z.string().max(64),
  reason: z.string().optional(),
  important: z.boolean().optional(),
});
const scrollSchema = z.object({
  amount: z.coerce.number().default(3),
  direction: z.enum(["up", "down", "left", "right"]).optional(),
  x: gridCoord.optional(),
  y: gridCoord.optional(),
});
const waitSchema = z.object({
  ms: z.coerce.number().min(100).max(30_000).default(1000),
});

const ACTION_SETTLE_MS = 140;
const LAUNCH_SETTLE_MS = 300;
const BATCH_STEP_DELAY_MS = 60;

const IMPORTANT_TASK_PATTERN =
  /\b(delete|deleting|remove|removing|trash|erase|erasing|clear|clearing|close|closing|quit|quitting|exit|exiting|save|saving|overwrite|overwriting|uninstall|reset|resetting|format|formatting|discard|discarding)\b/i;

const IMPORTANT_SHORTCUTS = new Set([
  "cmd+w",
  "ctrl+w",
  "cmd+q",
  "alt+f4",
  "cmd+s",
  "ctrl+s",
  "cmd+shift+s",
  "ctrl+shift+s",
  "cmd+backspace",
  "cmd+delete",
  "cmd+option+esc",
]);

function normalizeChord(keys: string): string {
  return keys
    .split("+")
    .map((part) => {
      const token = part.trim().toLowerCase();
      if (token === "command" || token === "meta" || token === "super" || token === "win") {
        return "cmd";
      }
      if (token === "control") return "ctrl";
      if (token === "alt") return "option";
      if (token === "escape") return "esc";
      return token;
    })
    .join("+");
}

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      window.clearTimeout(id);
      resolve();
    };
    const id = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isImportantAction(
  toolName: string,
  args: Record<string, unknown>,
  description: string,
): boolean {
  if (args.important === true) {
    return true;
  }
  const reason = typeof args.reason === "string" ? args.reason : "";
  if (IMPORTANT_TASK_PATTERN.test(reason) || IMPORTANT_TASK_PATTERN.test(description)) {
    return true;
  }
  if (toolName === "press_keys" && typeof args.keys === "string") {
    const chord = normalizeChord(args.keys);
    if (IMPORTANT_SHORTCUTS.has(chord)) {
      return true;
    }
  }
  if (toolName === "type_text" && typeof args.text === "string") {
    if (IMPORTANT_TASK_PATTERN.test(args.text) && /\b(rm\s|del\s|unlink|drop\s)/i.test(args.text)) {
      return true;
    }
  }
  return false;
}

export type ToolOutcome = { result: string; images?: string[]; failed?: boolean };

export type RunToolOptions = {
  captureAfter?: boolean;
  ensureNonInteractive?: boolean;
  skipApproval?: boolean;
  signal?: AbortSignal;
};

type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  controlsComputer: boolean;
  describe: (args: Record<string, unknown>) => string;
  run: (args: Record<string, unknown>, opts: RunToolOptions) => Promise<ToolOutcome>;
};

const noParams = { type: "object", properties: {} };
const pointParams = {
  type: "object",
  properties: {
    x: { type: "number", description: "Horizontal position, 0 (left) to 1000 (right)" },
    y: { type: "number", description: "Vertical position, 0 (top) to 1000 (bottom)" },
  },
  required: ["x", "y"],
};

function settleDelayFor(action: OverlayAction, captureAfter: boolean): number {
  if (!captureAfter) {
    return BATCH_STEP_DELAY_MS;
  }
  if (action.type === "open_app" || action.type === "open_url") {
    return LAUNCH_SETTLE_MS;
  }
  return ACTION_SETTLE_MS;
}

async function act(action: OverlayAction, opts: RunToolOptions): Promise<ToolOutcome> {
  const captureAfter = opts.captureAfter ?? true;
  await performAction(action);
  await delay(settleDelayFor(action, captureAfter), opts.signal);
  if (opts.signal?.aborted) {
    return { result: "stopped" };
  }
  if (!captureAfter) {
    return { result: "action executed (batched; final screenshot will follow)" };
  }
  try {
    const capture = await captureScreen();
    const cursor = capture.cursor
      ? `mouse at x=${Math.round(capture.cursor.x)}, y=${Math.round(capture.cursor.y)}`
      : "mouse position unknown";
    return {
      result: `ok (${cursor})`,
      images: [capture.imageBase64],
    };
  } catch {
    return { result: "action executed" };
  }
}

const tools: ToolDefinition[] = [
  {
    name: "look_at_screen",
    description:
      "Capture the screen. Returns a screenshot and the mouse position on a 0-1000 grid.",
    parameters: noParams,
    controlsComputer: false,
    describe: () => "Look at the screen",
    run: async () => {
      const capture = await captureScreen();
      const cursor = capture.cursor
        ? `mouse at x=${Math.round(capture.cursor.x)}, y=${Math.round(capture.cursor.y)}`
        : "mouse position unknown";
      return { result: `screenshot attached; ${cursor}`, images: [capture.imageBase64] };
    },
  },
  {
    name: "zoom_screen",
    description:
      "Capture a magnified crop around (x, y) with fine 10-unit grid lines and 50-unit labels in the global 0-1000 coordinate space. Use before clicking small targets (close buttons, icons, tabs) or after a missed click.",
    parameters: {
      type: "object",
      properties: {
        ...pointParams.properties,
        span: {
          type: "number",
          description: "Grid width/height of the crop (60-400, default 160)",
        },
      },
      required: ["x", "y"],
    },
    controlsComputer: false,
    describe: (args) => {
      const { x, y } = zoomSchema.parse(args);
      return `Zoom near (${Math.round(x)}, ${Math.round(y)})`;
    },
    run: async (args) => {
      const parsed = zoomSchema.parse(args);
      const capture = await captureRegion(parsed.x, parsed.y, parsed.span);
      const cursor = capture.cursor
        ? `mouse at x=${Math.round(capture.cursor.x)}, y=${Math.round(capture.cursor.y)}`
        : "mouse position unknown";
      return {
        result: `zoomed region near (${Math.round(parsed.x)}, ${Math.round(parsed.y)}) attached (coordinates still use the global 0-1000 grid); ${cursor}`,
        images: [capture.imageBase64],
      };
    },
  },
  {
    name: "point_at",
    description:
      "Move the visual assistant indicator to a grid position solely to show the user where something is (does NOT click or interact).",
    parameters: pointParams,
    controlsComputer: false,
    describe: () => "Point at something",
    run: async (args) => {
      useAssistantStore.getState().pointAt(pointSchema.parse(args));
      return { result: "pointing (visual only; call click if you need to click this position)" };
    },
  },
  {
    name: "stop_pointing",
    description: "Send the assistant cursor back home.",
    parameters: noParams,
    controlsComputer: false,
    describe: () => "Stop pointing",
    run: async () => {
      useAssistantStore.getState().goHome();
      return { result: "stopped" };
    },
  },
  {
    name: "move_mouse",
    description:
      "Smoothly move the real mouse cursor to a grid position without clicking (useful for hover menus and tooltips).",
    parameters: {
      type: "object",
      properties: {
        ...pointParams.properties,
        reason: {
          type: "string",
          description: "Short label of what is being hovered (e.g. 'File menu', 'Chart tooltip')",
        },
      },
      required: ["x", "y"],
    },
    controlsComputer: true,
    describe: (args) => {
      const { x, y, reason } = moveMouseSchema.parse(args);
      const label = `Move mouse to (${Math.round(x)}, ${Math.round(y)})`;
      return reason ? `${label} — ${reason}` : label;
    },
    run: async (args, opts) => {
      const parsed = moveMouseSchema.parse(args);
      const store = useAssistantStore.getState();
      store.pointAt({ x: parsed.x, y: parsed.y });
      store.setAiCursor({ x: parsed.x, y: parsed.y, clicking: false, label: parsed.reason });
      return act({ type: "move_mouse", x: parsed.x, y: parsed.y }, opts);
    },
  },
  {
    name: "click",
    description:
      "Smoothly move the real mouse cursor to a grid position and click (supports left/right/middle and single/double/triple click).",
    parameters: {
      type: "object",
      properties: {
        ...pointParams.properties,
        button: { type: "string", enum: ["left", "right", "middle"] },
        double: { type: "boolean" },
        clicks: {
          type: "number",
          description: "Click count: 1 (single), 2 (double), or 3 (triple-click to select line)",
        },
        reason: {
          type: "string",
          description: "Short label of what is being clicked (e.g. 'Delete button', 'Search input')",
        },
        important: {
          type: "boolean",
          description:
            "Set true ONLY if this click deletes, removes, closes, quits, saves, or overwrites something important",
        },
      },
      required: ["x", "y"],
    },
    controlsComputer: true,
    describe: (args) => {
      const { x, y, double, clicks, button, reason } = clickSchema.parse(args);
      const count = clicks ?? (double ? 2 : 1);
      const prefix =
        count === 3
          ? "Triple-click"
          : count === 2
            ? "Double-click"
            : button === "right"
              ? "Right-click"
              : button === "middle"
                ? "Middle-click"
                : "Click";
      const actionLabel = `${prefix} at (${Math.round(x)}, ${Math.round(y)})`;
      return reason ? `${actionLabel} — ${reason}` : actionLabel;
    },
    run: async (args, opts) => {
      const parsed = clickSchema.parse(args);
      const store = useAssistantStore.getState();
      store.pointAt({ x: parsed.x, y: parsed.y });
      store.setAiCursor({ x: parsed.x, y: parsed.y, clicking: true, label: parsed.reason });
      try {
        return await act(
          {
            type: "click",
            x: parsed.x,
            y: parsed.y,
            button: parsed.button,
            double: parsed.double,
            clicks: parsed.clicks,
          },
          opts,
        );
      } finally {
        useAssistantStore.getState().setAiCursor({
          x: parsed.x,
          y: parsed.y,
          clicking: false,
          label: parsed.reason,
        });
      }
    },
  },
  {
    name: "drag",
    description: "Drag from one grid position to another.",
    parameters: {
      type: "object",
      properties: {
        from_x: { type: "number", description: "Start horizontal position (0-1000)" },
        from_y: { type: "number", description: "Start vertical position (0-1000)" },
        to_x: { type: "number", description: "End horizontal position (0-1000)" },
        to_y: { type: "number", description: "End vertical position (0-1000)" },
        reason: { type: "string", description: "Short description of the drag action" },
        important: {
          type: "boolean",
          description: "Set true ONLY if dragging to trash/delete/remove or overwriting files",
        },
      },
      required: ["from_x", "from_y", "to_x", "to_y"],
    },
    controlsComputer: true,
    describe: (args) => {
      const { from_x, from_y, to_x, to_y, reason } = dragSchema.parse(args);
      const label = `Drag (${Math.round(from_x)}, ${Math.round(from_y)}) → (${Math.round(to_x)}, ${Math.round(to_y)})`;
      return reason ? `${label} — ${reason}` : label;
    },
    run: async (args, opts) => {
      const parsed = dragSchema.parse(args);
      useAssistantStore.getState().pointAt({ x: parsed.from_x, y: parsed.from_y });
      const outcome = await act(
        {
          type: "drag",
          from_x: parsed.from_x,
          from_y: parsed.from_y,
          to_x: parsed.to_x,
          to_y: parsed.to_y,
        },
        opts,
      );
      useAssistantStore.getState().pointAt({ x: parsed.to_x, y: parsed.to_y });
      return outcome;
    },
  },
  {
    name: "type_text",
    description: "Type text into the focused field.",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string" },
        press_return: { type: "boolean", description: "Press Return after typing" },
        reason: { type: "string", description: "Short description of what is being typed" },
        important: {
          type: "boolean",
          description: "Set true ONLY if typing executes a destructive/saving/closing action",
        },
      },
      required: ["text"],
    },
    controlsComputer: true,
    describe: (args) => {
      const { text, press_return } = typeTextSchema.parse(args);
      return `Type "${text.slice(0, 80)}"${press_return ? " + Return" : ""}`;
    },
    run: (args, opts) => {
      const parsed = typeTextSchema.parse(args);
      return act(
        {
          type: "type_text",
          text: parsed.text,
          press_return: parsed.press_return,
        },
        opts,
      );
    },
  },
  {
    name: "press_keys",
    description: 'Press a shortcut such as "cmd+c", "enter" or "cmd+shift+4".',
    parameters: {
      type: "object",
      properties: {
        keys: { type: "string" },
        reason: { type: "string", description: "Short description of what the shortcut does" },
        important: {
          type: "boolean",
          description:
            "Set true ONLY if this shortcut deletes, removes, closes, quits, or saves something",
        },
      },
      required: ["keys"],
    },
    controlsComputer: true,
    describe: (args) => {
      const { keys, reason } = pressKeysSchema.parse(args);
      return reason ? `Press ${keys} (${reason})` : `Press ${keys}`;
    },
    run: (args, opts) => {
      const parsed = pressKeysSchema.parse(args);
      return act({ type: "press", keys: parsed.keys }, opts);
    },
  },
  {
    name: "scroll",
    description: "Scroll in a direction (up, down, left, right), optionally at a grid position.",
    parameters: {
      type: "object",
      properties: {
        amount: { type: "number", description: "Scroll amount (1 to 50)" },
        direction: { type: "string", enum: ["up", "down", "left", "right"] },
        x: { type: "number", description: "Optional horizontal position (0-1000)" },
        y: { type: "number", description: "Optional vertical position (0-1000)" },
      },
      required: ["amount"],
    },
    controlsComputer: true,
    describe: (args) => {
      const { amount, direction } = scrollSchema.parse(args);
      return `Scroll ${direction ?? (amount < 0 ? "up" : "down")} (${Math.abs(Math.trunc(amount))})`;
    },
    run: async (args, opts) => {
      const parsed = scrollSchema.parse(args);
      if (parsed.x !== undefined && parsed.y !== undefined) {
        useAssistantStore.getState().pointAt({ x: parsed.x, y: parsed.y });
      }
      const direction = parsed.direction ?? (parsed.amount < 0 ? "up" : "down");
      return act(
        {
          type: "scroll",
          amount: Math.max(1, Math.abs(Math.trunc(parsed.amount))),
          direction,
          x: parsed.x,
          y: parsed.y,
        },
        opts,
      );
    },
  },
  {
    name: "open_url",
    description: "Open an http(s) URL in the default browser.",
    parameters: {
      type: "object",
      properties: { url: { type: "string" } },
      required: ["url"],
    },
    controlsComputer: true,
    describe: (args) => `Open ${z.object({ url: z.string() }).parse(args).url}`,
    run: (args, opts) => {
      const rawUrl = z.object({ url: z.string().min(1) }).parse(args).url;
      const normalized = z.url().parse(normalizeUrlInput(rawUrl));
      return act({ type: "open_url", url: normalized }, opts);
    },
  },
  {
    name: "open_app",
    description: "Open an installed application by name.",
    parameters: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
    controlsComputer: true,
    describe: (args) => `Open app ${z.object({ name: z.string() }).parse(args).name}`,
    run: (args, opts) =>
      act(
        { type: "open_app", ...z.object({ name: z.string().min(1).max(64) }).parse(args) },
        opts,
      ),
  },
  {
    name: "wait",
    description:
      "Wait (100-30000 ms) for an app, page, download, or build to finish loading, then return a fresh screenshot.",
    parameters: {
      type: "object",
      properties: {
        ms: { type: "number", description: "Milliseconds to wait (100 to 30000)" },
      },
    },
    controlsComputer: false,
    describe: (args) => `Wait ${Math.round(waitSchema.parse(args).ms)}ms`,
    run: async (args, opts) => {
      const { ms } = waitSchema.parse(args);
      await delay(ms, opts.signal);
      if (opts.signal?.aborted) {
        return { result: "stopped" };
      }
      if (opts.captureAfter === false) {
        return { result: `waited ${Math.round(ms)}ms` };
      }
      const capture = await captureScreen();
      const cursor = capture.cursor
        ? `mouse at x=${Math.round(capture.cursor.x)}, y=${Math.round(capture.cursor.y)}`
        : "mouse position unknown";
      return {
        result: `waited ${Math.round(ms)}ms; screenshot attached (${cursor})`,
        images: [capture.imageBase64],
      };
    },
  },
];

const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

export function isComputerControlTool(name: string): boolean {
  return toolsByName.get(name)?.controlsComputer ?? false;
}

export function describeToolCall(name: string, args: Record<string, unknown>): string {
  const tool = toolsByName.get(name);
  if (!tool) return name;
  try {
    return tool.describe(args);
  } catch {
    return name;
  }
}

export function isCallImportant(name: string, args: Record<string, unknown>): boolean {
  const tool = toolsByName.get(name);
  if (!tool || !tool.controlsComputer) return false;
  const description = describeToolCall(name, args);
  return isImportantAction(tool.name, args, description);
}

export function requestBatchApproval(
  steps: PendingStep[],
  title?: string,
): Promise<ApprovalDecision> {
  return new Promise((resolve) => {
    const { setPending } = useAssistantStore.getState();
    setPending({
      title,
      description: steps[0]?.description ?? "Run computer control actions",
      steps,
      resolve: (decision) => {
        setPending(null);
        resolve(decision);
      },
    });
  });
}

export const toolSchemas = tools.map((tool) => ({
  type: "function" as const,
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  },
}));

function requestApproval(description: string): Promise<ApprovalDecision> {
  return requestBatchApproval([{ description, important: true }]);
}

export async function runTool(
  name: string,
  args: Record<string, unknown>,
  opts: RunToolOptions = {},
): Promise<ToolOutcome> {
  const tool = toolsByName.get(name);
  if (!tool) return { result: `unknown tool: ${name}`, failed: true };

  try {
    useAssistantStore.getState().setActivity("acting");
    if (tool.controlsComputer) {
      const description = tool.describe(args);
      if (!opts.skipApproval && isImportantAction(tool.name, args, description)) {
        const decision = await requestApproval(description);
        if (decision === "deny") {
          useAssistantStore.getState().setActivity("thinking");
          return { result: "the user denied this action", failed: true };
        }
      }
      if (opts.ensureNonInteractive !== false) {
        await setInteractive(false);
      }
    }

    // `tool.run` is awaited into a named result rather than returned directly, so the
    // resting state lands *after* the tool finishes. Setting it before the call would
    // overwrite "acting" before the tool had executed, and the pet would never show
    // `working` at all — spec §10.2 row 1.
    const outcome = await tool.run(args, opts);
    useAssistantStore.getState().setActivity("thinking");
    return outcome;
  } catch (error) {
    // Deliberate rather than inherited: this catch *returns* an error result instead of
    // throwing, so the agent loop carries on with another model round-trip. The pet
    // shows the error pose there anyway, because a tool that did not execute is the
    // honest reading of §10.2 row 1's "a tool is executing" — and it is self-healing,
    // since the next tool or the run's terminal write overwrites it. Bounded by design,
    // not stuck.
    useAssistantStore.getState().setActivity("error");
    const message = error instanceof Error ? error.message : String(error);
    return { result: `error: ${message}`, failed: true };
  }
}
