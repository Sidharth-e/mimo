import { z } from "zod";

export const systemStatsSchema = z.object({
  cpuUsage: z.number(),
  memoryUsed: z.number(),
  memoryTotal: z.number(),
  temperature: z.number().nullable(),
});
export type SystemStats = z.infer<typeof systemStatsSchema>;

export const gridPointSchema = z.object({
  x: z.number(),
  y: z.number(),
});
export type GridPoint = z.infer<typeof gridPointSchema>;

export const screenCaptureSchema = z.object({
  imageBase64: z.string(),
  cursor: gridPointSchema.nullable(),
});
export type ScreenCapture = z.infer<typeof screenCaptureSchema>;

export const settledCaptureSchema = screenCaptureSchema.extend({ settled: z.boolean() });
export type SettledCapture = z.infer<typeof settledCaptureSchema>;

export const ollamaToolCallSchema = z.object({
  function: z.object({
    name: z.string(),
    arguments: z.record(z.string(), z.unknown()).default({}),
  }),
});
export type OllamaToolCall = z.infer<typeof ollamaToolCallSchema>;

export const ollamaChatResponseSchema = z.object({
  message: z.object({
    role: z.string(),
    content: z.string().default(""),
    tool_calls: z.array(ollamaToolCallSchema).optional(),
  }),
});
export type OllamaChatResponse = z.infer<typeof ollamaChatResponseSchema>;

export const gridRectSchema = z.object({ x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number() });
export type GridRect = z.infer<typeof gridRectSchema>;

export const uiElementSchema = z.object({
  role: z.string(),
  label: z.string(),
  rect: gridRectSchema,
  visible: z.boolean(),
  scrollHint: z.enum(["up", "down", "left", "right"]).nullable(),
  scrollArea: z.number().nullable(),
  enabled: z.boolean(),
  focused: z.boolean(),
});
export type UiElement = z.infer<typeof uiElementSchema>;

export const uiSnapshotSchema = z.object({
  trusted: z.boolean(),
  app: z.string(),
  pid: z.number(),
  window: z
    .object({
      title: z.string(),
      rect: gridRectSchema,
      minimized: z.boolean(),
      fullscreen: z.boolean(),
      coverage: z.number(),
    })
    .nullable(),
  minimizedWindows: z.number(),
  elements: z.array(uiElementSchema),
  scrollAreas: z.array(gridRectSchema),
  truncated: z.boolean(),
});
export type UiSnapshot = z.infer<typeof uiSnapshotSchema>;
