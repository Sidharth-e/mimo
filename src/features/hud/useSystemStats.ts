import { useQuery } from "@tanstack/react-query";
import { fetchSystemStats } from "../../lib/tauri";

const POLL_INTERVAL_MS = 1000;

export function useSystemStats() {
  return useQuery({
    queryKey: ["system-stats"],
    queryFn: fetchSystemStats,
    refetchInterval: POLL_INTERVAL_MS,
    refetchIntervalInBackground: true,
    staleTime: 0,
  });
}
