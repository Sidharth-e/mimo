import { Pet } from "../pet/Pet";
import { AgentPanel } from "./AgentPanel";
import { AiCursor } from "./AiCursor";
import { AskUser } from "./AskUser";
import { AssistantBar } from "./AssistantBar";
import { ConfirmAction } from "./ConfirmAction";
import { useAssistantController } from "./useAssistant";

export function Assistant() {
  useAssistantController();

  return (
    <>
      {/* The bubble is no longer here: it lives inside `Pet`'s wrapper, which owns the coordinate
          it anchors to, and `Pet` is what decides between its two anchors (spec §9). */}
      <Pet />
      <AgentPanel />
      <AiCursor />
      <AssistantBar />
      <ConfirmAction />
      <AskUser />
    </>
  );
}
