import { z } from "zod";
import { captureScreen, performAction, type OverlayAction } from "../../lib/tauri";
import { useAssistantStore } from "./store";

const gridCoord = z.coerce.number().min(0).max(1000);

const pointSchema = z.object({ x: gridCoord, y: gridCoord });
const clickSchema = pointSchema.extend({
  button: z.enum(["left", "right"]).optional(),
  double: z.boolean().optional(),
});

export type ToolOutcome = { result: string; images?: string[] };

type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  controlsComputer: boolean;
  describe: (args: Record<string, unknown>) => string;
  run: (args: Record<string, unknown>) => Promise<ToolOutcome>;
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

async function act(action: OverlayAction): Promise<ToolOutcome> {
  await performAction(action);
  return { result: "done" };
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
    name: "point_at",
    description: "Move the on-screen assistant cursor to a grid position to show the user something.",
    parameters: pointParams,
    controlsComputer: false,
    describe: () => "Point at something",
    run: async (args) => {
      useAssistantStore.getState().setPointer(pointSchema.parse(args));
      return { result: "pointing" };
    },
  },
  {
    name: "stop_pointing",
    description: "Hide the assistant cursor.",
    parameters: noParams,
    controlsComputer: false,
    describe: () => "Stop pointing",
    run: async () => {
      useAssistantStore.getState().setPointer(null);
      return { result: "stopped" };
    },
  },
  {
    name: "click",
    description: "Click the real mouse at a grid position.",
    parameters: {
      type: "object",
      properties: {
        ...pointParams.properties,
        button: { type: "string", enum: ["left", "right"] },
        double: { type: "boolean" },
      },
      required: ["x", "y"],
    },
    controlsComputer: true,
    describe: (args) => {
      const { x, y, double } = clickSchema.parse(args);
      return `${double ? "Double-click" : "Click"} at (${Math.round(x)}, ${Math.round(y)})`;
    },
    run: (args) => act({ type: "click", ...clickSchema.parse(args) }),
  },
  {
    name: "type_text",
    description: "Type text into the focused field.",
    parameters: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    },
    controlsComputer: true,
    describe: (args) => `Type "${z.object({ text: z.string() }).parse(args).text.slice(0, 80)}"`,
    run: (args) => act({ type: "type_text", ...z.object({ text: z.string().max(2000) }).parse(args) }),
  },
  {
    name: "press_keys",
    description: 'Press a shortcut such as "cmd+c", "enter" or "cmd+shift+4".',
    parameters: {
      type: "object",
      properties: { keys: { type: "string" } },
      required: ["keys"],
    },
    controlsComputer: true,
    describe: (args) => `Press ${z.object({ keys: z.string() }).parse(args).keys}`,
    run: (args) => act({ type: "press", ...z.object({ keys: z.string().max(64) }).parse(args) }),
  },
  {
    name: "scroll",
    description: "Scroll vertically. Positive scrolls down, negative up.",
    parameters: {
      type: "object",
      properties: { amount: { type: "number" } },
      required: ["amount"],
    },
    controlsComputer: true,
    describe: (args) => `Scroll ${z.object({ amount: z.coerce.number() }).parse(args).amount}`,
    run: (args) =>
      act({ type: "scroll", amount: Math.trunc(z.object({ amount: z.coerce.number() }).parse(args).amount) }),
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
    run: (args) => act({ type: "open_url", ...z.object({ url: z.url() }).parse(args) }),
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
    run: (args) => act({ type: "open_app", ...z.object({ name: z.string().max(64) }).parse(args) }),
  },
];

const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

export const toolSchemas = tools.map((tool) => ({
  type: "function" as const,
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  },
}));

function requestApproval(description: string): Promise<boolean> {
  return new Promise((resolve) => {
    const { setPending } = useAssistantStore.getState();
    setPending({
      description,
      resolve: (approved) => {
        setPending(null);
        resolve(approved);
      },
    });
  });
}

export async function runTool(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolOutcome> {
  const tool = toolsByName.get(name);
  if (!tool) return { result: `unknown tool: ${name}` };

  try {
    if (tool.controlsComputer) {
      const approved = await requestApproval(tool.describe(args));
      if (!approved) return { result: "the user denied this action" };
    }
    return await tool.run(args);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { result: `error: ${message}` };
  }
}
