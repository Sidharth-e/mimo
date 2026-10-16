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
