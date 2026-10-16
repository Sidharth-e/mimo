import { AssistantBar } from "./AssistantBar";
import { ConfirmAction } from "./ConfirmAction";
import { PointerCursor } from "./PointerCursor";
import { SpeechBubble } from "./SpeechBubble";
import { useAssistantController } from "./useAssistant";

export function Assistant() {
  useAssistantController();

  return (
    <>
      <PointerCursor />
      <SpeechBubble />
      <AssistantBar />
      <ConfirmAction />
    </>
  );
}
