import { Pet } from "../pet/Pet";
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
      <Pet />
      <SpeechBubble />
      <AssistantBar />
      <ConfirmAction />
    </>
  );
}
