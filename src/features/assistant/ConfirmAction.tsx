import { useAssistantStore } from "./store";

export function ConfirmAction() {
  const pending = useAssistantStore((state) => state.pending);
  if (!pending) return null;

  return (
    <div
      role="alertdialog"
      aria-labelledby="confirm-title"
      className="surface fixed top-6 left-1/2 flex w-[420px] max-w-[90vw] -translate-x-1/2 flex-col gap-3 p-4"
    >
      <h2 id="confirm-title" className="text-sm font-semibold">
        mimo wants to control your computer
      </h2>
      <p className="num text-sm text-muted">{pending.description}</p>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={() => pending.resolve(false)}>
          Deny
        </button>
        <button type="button" className="btn-primary" autoFocus onClick={() => pending.resolve(true)}>
          Allow
        </button>
      </div>
    </div>
  );
}
