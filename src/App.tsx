import { getCurrentWindow } from "@tauri-apps/api/window";
import { Assistant } from "./features/assistant/Assistant";
import { Hud } from "./features/hud/Hud";
import { ASSISTANT_LABEL } from "./lib/tauri";

const isAssistantWindow = getCurrentWindow().label === ASSISTANT_LABEL;

function App() {
  if (isAssistantWindow) {
    return (
      <main className="h-full">
        <Assistant />
      </main>
    );
  }

  return (
    <main className="h-full p-2.5">
      <Hud />
    </main>
  );
}

export default App;
