import { useState, type FormEvent } from "react";
import { useSettingsStore } from "./settings";
import { useAssistantStore } from "./store";
import { useClearApiKey, useHasApiKey, useSaveApiKey } from "./useApiKey";

export function SettingsPanel() {
  const { data: hasKey } = useHasApiKey();
  const save = useSaveApiKey();
  const clear = useClearApiKey();
  const model = useSettingsStore((state) => state.model);
  const setModel = useSettingsStore((state) => state.setModel);
  const setSettingsOpen = useAssistantStore((state) => state.setSettingsOpen);
  const [key, setKey] = useState("");
  const [modelDraft, setModelDraft] = useState(model);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setModel(modelDraft);
    if (key.trim()) {
      await save.mutateAsync(key);
      setKey("");
    }
    setSettingsOpen(false);
  };

  const error = save.error ?? clear.error;

  return (
    <form
      onSubmit={submit}
      className="surface fixed bottom-16 left-1/2 flex w-[560px] max-w-[90vw] -translate-x-1/2 flex-col gap-3 p-4"
    >
      <h2 className="text-sm font-semibold">mimo settings</h2>

      <div className="flex flex-col gap-1">
        <label htmlFor="ollama-key" className="label-caption">
          Ollama API key {hasKey ? "(saved in your system keychain)" : ""}
        </label>
        <input
          id="ollama-key"
          type="password"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          placeholder={hasKey ? "Enter a new key to replace the saved one" : "Paste your key"}
          autoComplete="off"
          spellCheck={false}
          className="field"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="ollama-model" className="label-caption">
          Model (must support vision and tools)
        </label>
        <input
          id="ollama-model"
          value={modelDraft}
          onChange={(event) => setModelDraft(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="field"
        />
      </div>

      {error ? (
        <p role="alert" className="text-sm text-error">
          {error.message}
        </p>
      ) : null}

      <div className="flex justify-between gap-2">
        <button
          type="button"
          className="btn-danger"
          disabled={!hasKey || clear.isPending}
          onClick={() => clear.mutate("")}
        >
          Remove key
        </button>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary" onClick={() => setSettingsOpen(false)}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>
            Save
          </button>
        </div>
      </div>
    </form>
  );
}
