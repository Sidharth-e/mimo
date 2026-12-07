// Same eased quadratic-bezier arc as `GlidePath` in `src-tauri/src/control.rs` (ported from
// roso), so the drawn AI cursor and the real macOS cursor travel together. Points are in CSS
// pixels; the Rust side works in screen points, which on the overlay's full-screen window match.

export type Point = { x: number; y: number };

export type Glide = {
  durationMs: number;
  pointAt: (t: number) => Point;
  svg: string;
};

export function easeInOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function glidePath(start: Point, end: Point): Glide {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  const bend = Math.min(distance * 0.16, 90);
  const control =
    distance > 0 ? { x: mx + (-dy / distance) * bend, y: my + (dx / distance) * bend } : { x: mx, y: my };
  // Mirrors `DIRECT_MOVE_THRESHOLD` (12) in control.rs: tiny hops snap.
  const durationMs = distance < 12 ? 0 : Math.min(480, Math.max(220, 180 + distance * 0.22));
  const pointAt = (t: number): Point => {
    const e = easeInOutCubic(t);
    const u = 1 - e;
    return {
      x: u * u * start.x + 2 * u * e * control.x + e * e * end.x,
      y: u * u * start.y + 2 * u * e * control.y + e * e * end.y,
    };
  };
  const svg = `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`;
  return { durationMs, pointAt, svg };
}
