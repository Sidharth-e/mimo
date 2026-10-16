import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { resetApiKeyCache } from "../../lib/api";
import { clearOllamaApiKey, fetchOllamaApiKey, saveOllamaApiKey } from "../../lib/tauri";

const API_KEY_QUERY = ["ollama-api-key-present"];

export function useHasApiKey() {
  return useQuery({
    queryKey: API_KEY_QUERY,
    queryFn: async () => (await fetchOllamaApiKey()) !== null,
    staleTime: Infinity,
  });
}

function useKeyMutation(mutationFn: (key: string) => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      resetApiKeyCache();
      await queryClient.invalidateQueries({ queryKey: API_KEY_QUERY });
    },
  });
}

export const useSaveApiKey = () => useKeyMutation(saveOllamaApiKey);
export const useClearApiKey = () => useKeyMutation(() => clearOllamaApiKey());
