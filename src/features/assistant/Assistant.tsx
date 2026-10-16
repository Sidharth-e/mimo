import { Pet } from "../pet/Pet";
import { AssistantBar } from "./AssistantBar";
import { ConfirmAction } from "./ConfirmAction";
import { SpeechBubble } from "./SpeechBubble";
import { useAssistantController } from "./useAssistant";

export function Assistant() {
  useAssistantController();

  return (
    <>
      <Pet />
      <SpeechBubble />
      <AssistantBar />
      <ConfirmAction />
    </>
  );
}
