export type Tone = "ok" | "warn" | "hot";

export const WARN_PERCENT = 70;
export const HOT_PERCENT = 90;
export const WARN_CELSIUS = 80;
export const HOT_CELSIUS = 92;
export const CELSIUS_CEILING = 100;

export function toneFor(value: number, warn: number, hot: number): Tone {
  if (value >= hot) return "hot";
  if (value >= warn) return "warn";
  return "ok";
}

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function formatGigabytes(bytes: number): string {
  const gigabytes = bytes / 1024 ** 3;
  return gigabytes >= 10 ? gigabytes.toFixed(0) : gigabytes.toFixed(1);
}

export const toneStroke: Record<Tone, string> = {
  ok: "stroke-info",
  warn: "stroke-warning",
  hot: "stroke-error",
};

export const toneBackground: Record<Tone, string> = {
  ok: "bg-info",
  warn: "bg-warning",
  hot: "bg-error",
};
