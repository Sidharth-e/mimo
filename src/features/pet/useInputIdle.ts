import { useQuery } from "@tanstack/react-query";
import { fetchInputIdleSeconds } from "../../lib/tauri";
import { IDLE_POLL_MS } from "./presence";

export function useInputIdleSeconds(enabled: boolean): number | null {
  const query = useQuery({
    queryKey: ["input-idle"],
    queryFn: fetchInputIdleSeconds,
    enabled,
    refetchInterval: enabled ? IDLE_POLL_MS : false,
    // The stage window is unfocused by design (§4.2), so a plain interval would be throttled
    // by the browser and the pet would roam on a stale reading. Same reason as `useCursorPosition`.
    refetchIntervalInBackground: true,
    staleTime: 0,
  });

  // `undefined` (no data yet) becomes `null` here, and that is this hook's one job beyond the
  // query: `presence.ts`'s row 2 reads an unknown idle time as "parked", so every launch's
  // first second must be unknown rather than a number. Passed through as a number it would
  // mean "idle since forever" and the pet would roam off a working user before the first poll.
  return query.data ?? null;
}
