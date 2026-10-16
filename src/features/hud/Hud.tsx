import { getCurrentWindow } from "@tauri-apps/api/window";
import type { MouseEvent } from "react";
import { Gauge } from "./Gauge";
import { Metric } from "./Metric";
import {
  CELSIUS_CEILING,
  HOT_CELSIUS,
  HOT_PERCENT,
  WARN_CELSIUS,
  WARN_PERCENT,
  formatGigabytes,
  toneFor,
} from "./tone";
import { useSystemStats } from "./useSystemStats";

export function Hud() {
  const startDragging = (event: MouseEvent) => {
    if (event.button !== 0) return;
    void getCurrentWindow().startDragging();
  };

  const { data: stats } = useSystemStats();

  const cpu = stats?.cpuUsage ?? 0;
  const memoryPercent =
    stats && stats.memoryTotal > 0 ? (stats.memoryUsed / stats.memoryTotal) * 100 : 0;
  const temperature = stats?.temperature ?? null;

  return (
    <aside
      onMouseDown={startDragging}
      className="surface flex size-full cursor-grab items-center gap-4 px-4 py-3 active:cursor-grabbing"
    >
      <Gauge percent={cpu} tone={toneFor(cpu, WARN_PERCENT, HOT_PERCENT)} label="cpu" />
      <div className="flex min-w-0 flex-1 flex-col gap-3.5">
        <Metric
          label="mem"
          value={stats ? formatGigabytes(stats.memoryUsed) : "—"}
          unit={stats ? `/ ${formatGigabytes(stats.memoryTotal)} GB` : undefined}
          meterPercent={memoryPercent}
          tone={toneFor(memoryPercent, WARN_PERCENT, HOT_PERCENT)}
        />
        <Metric
          label="temp"
          value={temperature === null ? "—" : temperature.toFixed(0)}
          unit={temperature === null ? undefined : "°C"}
          title={temperature === null ? "No temperature sensor is readable on this platform" : undefined}
          meterPercent={temperature === null ? 0 : (temperature / CELSIUS_CEILING) * 100}
          tone={temperature === null ? "ok" : toneFor(temperature, WARN_CELSIUS, HOT_CELSIUS)}
        />
      </div>
    </aside>
  );
}
