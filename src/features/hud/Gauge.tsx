import { clamp, toneStroke, type Tone } from "./tone";

type GaugeProps = {
  percent: number;
  tone: Tone;
  label: string;
};

export function Gauge({ percent, tone, label }: GaugeProps) {
  const value = clamp(percent, 0, 100);

  return (
    <div className="relative size-[92px] flex-none">
      <svg viewBox="0 0 100 100" aria-hidden="true" className="block size-full">
        <g transform="rotate(-225 50 50)">
          <circle
            cx="50"
            cy="50"
            r="42"
            pathLength={100}
            strokeDasharray="75 100"
            className="fill-none stroke-border stroke-[7] [stroke-linecap:round]"
          />
          <circle
            cx="50"
            cy="50"
            r="42"
            pathLength={100}
            strokeDasharray={`${value * 0.75} 100`}
            className={`fill-none stroke-[7] transition-[stroke-dasharray] duration-300 [stroke-linecap:round] ${toneStroke[tone]}`}
          />
        </g>
      </svg>
      <p
        className="absolute inset-0 m-0 flex flex-col items-center justify-center"
        role="status"
        aria-label={`${label} ${value.toFixed(0)} percent`}
      >
        <span className="num text-3xl leading-none font-medium">
          {value.toFixed(0)}
          <span className="ml-px text-sm font-normal text-muted">%</span>
        </span>
        <span className="label-caption">{label}</span>
      </p>
    </div>
  );
}
