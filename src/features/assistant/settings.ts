import { create } from "zustand";
import { persist } from "zustand/middleware";

export const DEFAULT_MODEL = "qwen3-vl:235b";

type SettingsState = {
  model: string;
  setModel: (model: string) => void;
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      model: DEFAULT_MODEL,
      setModel: (model) => set({ model: model.trim() || DEFAULT_MODEL }),
    }),
    { name: "mimo-settings" },
  ),
);
