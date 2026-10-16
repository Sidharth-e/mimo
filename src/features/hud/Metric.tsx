import { clamp, toneBackground, type Tone } from "./tone";

type MetricProps = {
  label: string;
  value: string;
  unit?: string;
  title?: string;
  meterPercent: number;
  tone: Tone;
};

export function Metric({ label, value, unit, title, meterPercent, tone }: MetricProps) {
  const width = clamp(meterPercent, 0, 100);

  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-2 gap-y-1" title={title}>
      <span className="label-caption">{label}</span>
      <span className="num text-[15px] font-medium">
        {value}
        {unit ? <span className="ml-1 font-sans text-[10px] text-muted">{unit}</span> : null}
      </span>
      <span className="col-span-full h-0.5 overflow-hidden rounded-full bg-border">
        <span
          className={`block h-full w-(--meter) rounded-full transition-[width] duration-300 ${toneBackground[tone]}`}
          style={{ "--meter": `${width}%` } as React.CSSProperties}
        />
      </span>
    </div>
  );
}
