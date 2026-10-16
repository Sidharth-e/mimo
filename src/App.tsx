import { useEffect, useState, type MouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./App.css";

/** Mirrors `SystemStats` in `src-tauri/src/stats.rs`. */
type SystemStats = {
  cpuUsage: number;
  memoryUsed: number;
  memoryTotal: number;
  temperature: number | null;
};

const POLL_INTERVAL_MS = 1000;

/**
 * Thresholds. Colour is reserved for these, so a healthy machine reads as a calm,
 * near-monochrome instrument instead of a wall of accents.
 */
const WARN_PERCENT = 70;
const HOT_PERCENT = 90;
const WARN_CELSIUS = 80;
const HOT_CELSIUS = 92;

/** The temperature meter is drawn against an absolute range, not a percentage. */
const CELSIUS_CEILING = 100;

type Tone = "ok" | "warn" | "hot";

function toneFor(value: number, warn: number, hot: number): Tone {
  if (value >= hot) return "hot";
  if (value >= warn) return "warn";
  return "ok";
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function formatGigabytes(bytes: number): string {
  const gigabytes = bytes / 1024 ** 3;
  return gigabytes >= 10 ? gigabytes.toFixed(0) : gigabytes.toFixed(1);
}

/**
 * The HUD's one loud element: a 270° gauge for the headline metric. Arc length carries the
 * reading pre-attentively, so it can be read from the corner of an eye mid-game.
 */
function Gauge({ percent, tone }: { percent: number; tone: Tone }) {
  const value = clamp(percent, 0, 100);

  return (
    <div className="gauge">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {/* Rotated so the 90° gap sits at the bottom and the arc fills the way a physical
            gauge does. `pathLength` normalises the circumference to 100, which makes the
            dash array read directly as a percentage. */}
        <g transform="rotate(-225 50 50)">
          <circle className="gauge-track" cx="50" cy="50" r="42" pathLength={100} />
          <circle
            className={`gauge-fill tone-${tone}`}
            cx="50"
            cy="50"
            r="42"
            pathLength={100}
            strokeDasharray={`${value * 0.75} 100`}
          />
        </g>
      </svg>
      <p className="gauge-readout">
        <span className="gauge-value">
          {value.toFixed(0)}
          <span className="gauge-unit">%</span>
        </span>
        <span className="gauge-label">cpu</span>
      </p>
    </div>
  );
}

function Metric({
  label,
  value,
  unit,
  title,
  meterPercent,
  tone,
}: {
  label: string;
  value: string;
  unit?: string;
  title?: string;
  meterPercent: number;
  tone: Tone;
}) {
  return (
    <div className="metric" title={title}>
      <span className="metric-label">{label}</span>
      <span className="metric-value">
        {value}
        {unit ? <span className="metric-unit">{unit}</span> : null}
      </span>
      <span className="metric-meter">
        <span
          className={`metric-meter-fill tone-${tone}`}
          style={{ width: `${clamp(meterPercent, 0, 100)}%` }}
        />
      </span>
    </div>
  );
}

function App() {
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const poll = async () => {
      try {
        const sample = await invoke<SystemStats>("system_stats");
        if (!cancelled) setStats(sample);
      } catch {
        // A dropped sample keeps the previous reading on screen rather than blanking the
        // HUD mid-game; the next tick usually recovers.
      }
    };

    void poll();
    const timer = setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const pending = listen<boolean>("overlay:edit-mode", (event) => {
      setEditing(event.payload);
    });
    return () => void pending.then((unlisten) => unlisten());
  }, []);

  const cpu = stats?.cpuUsage ?? 0;
  const hasStats = stats !== null;
  const memoryPercent =
    stats && stats.memoryTotal > 0 ? (stats.memoryUsed / stats.memoryTotal) * 100 : 0;
  const temperature = stats?.temperature ?? null;

  const startDragging = (event: MouseEvent) => {
    // In click-through mode the OS swallows these events entirely, so this is only
    // reachable in edit mode; the guard keeps that from depending on the platform.
    if (!editing || event.button !== 0) return;
    void getCurrentWindow().startDragging();
  };

  return (
    <main className={`panel${editing ? " is-editing" : ""}`} onMouseDown={startDragging}>
      <Gauge percent={cpu} tone={toneFor(cpu, WARN_PERCENT, HOT_PERCENT)} />

      <div className="metrics">
        <Metric
          label="mem"
          value={hasStats ? formatGigabytes(stats.memoryUsed) : "—"}
          unit={hasStats ? `/ ${formatGigabytes(stats.memoryTotal)} GB` : undefined}
          meterPercent={memoryPercent}
          tone={toneFor(memoryPercent, WARN_PERCENT, HOT_PERCENT)}
        />
        <Metric
          label="temp"
          value={temperature === null ? "—" : temperature.toFixed(0)}
          unit={temperature === null ? undefined : "°C"}
          title={
            temperature === null ? "No temperature sensor is readable on this platform" : undefined
          }
          meterPercent={temperature === null ? 0 : (temperature / CELSIUS_CEILING) * 100}
          tone={
            temperature === null ? "ok" : toneFor(temperature, WARN_CELSIUS, HOT_CELSIUS)
          }
        />
      </div>

      <p className="hint">drag to move, then ctrl+shift+o to lock</p>
    </main>
  );
}

export default App;
