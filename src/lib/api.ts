import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import axios, { AxiosError } from "axios";
import { fetchOllamaApiKey } from "./tauri";

const OLLAMA_BASE_URL = "https://ollama.com";
const REQUEST_TIMEOUT_MS = 90_000;

export class MissingApiKeyError extends Error {
  constructor() {
    super("No Ollama API key configured. Add one in mimo settings.");
  }
}

let cachedKey: Promise<string | null> | null = null;

export function resetApiKeyCache(): void {
  cachedKey = null;
}

function resolveApiKey(): Promise<string | null> {
  cachedKey ??= fetchOllamaApiKey();
  return cachedKey;
}

export const ollamaClient = axios.create({
  baseURL: OLLAMA_BASE_URL,
  timeout: REQUEST_TIMEOUT_MS,
  headers: { "Content-Type": "application/json" },
  adapter: "fetch",
  env: { fetch: tauriFetch },
});

ollamaClient.interceptors.request.use(async (config) => {
  const key = await resolveApiKey();
  if (!key) throw new MissingApiKeyError();
  config.headers.set("Authorization", `Bearer ${key}`);
  return config;
});

ollamaClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (error instanceof AxiosError) {
      const status = error.response?.status;
      if (status === 401 || status === 403) {
        return Promise.reject(new Error("Ollama rejected the API key."));
      }
      if (status === 429) {
        return Promise.reject(new Error("Ollama rate limit reached. Try again shortly."));
      }
      if (error.code === "ECONNABORTED") {
        return Promise.reject(new Error("The request to Ollama timed out."));
      }
      return Promise.reject(new Error(`Ollama request failed${status ? ` (${status})` : ""}.`));
    }
    return Promise.reject(error);
  },
);
