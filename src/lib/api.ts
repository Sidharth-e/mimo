import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import axios, { AxiosError } from "axios";
import { fetchOllamaApiKey } from "./tauri";

const OLLAMA_BASE_URL = "https://ollama.com";
const REQUEST_TIMEOUT_MS = 60_000;

export class MissingApiKeyError extends Error {
  constructor() {
    super("No Ollama API key configured. Add one in mimo settings.");
  }
}

export class OllamaApiError extends Error {
  readonly status?: number;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    opts?: { status?: number; retryable?: boolean; retryAfterMs?: number },
  ) {
    super(message);
    this.status = opts?.status;
    this.retryable = opts?.retryable ?? false;
    this.retryAfterMs = opts?.retryAfterMs;
  }
}

function parseRetryAfterMs(header: unknown): number | undefined {
  if (typeof header !== "string") return undefined;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(60_000, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) {
      return Math.min(60_000, delta);
    }
  }
  return undefined;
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
      if (error.code === "ERR_CANCELED") {
        return Promise.reject(error);
      }
      const status = error.response?.status;
      if (status === 401 || status === 403) {
        return Promise.reject(new OllamaApiError("Ollama rejected the API key.", { status }));
      }
      if (status === 429) {
        const retryAfterMs = parseRetryAfterMs(error.response?.headers?.["retry-after"]);
        return Promise.reject(
          new OllamaApiError("Ollama rate limit reached. Try again shortly.", {
            status,
            retryable: true,
            retryAfterMs,
          }),
        );
      }
      if (error.code === "ECONNABORTED") {
        return Promise.reject(
          new OllamaApiError("The request to Ollama timed out.", { retryable: true }),
        );
      }
      const retryable = status === undefined || status >= 500;
      return Promise.reject(
        new OllamaApiError(`Ollama request failed${status ? ` (${status})` : ""}.`, {
          status,
          retryable,
        }),
      );
    }
    return Promise.reject(error);
  },
);
