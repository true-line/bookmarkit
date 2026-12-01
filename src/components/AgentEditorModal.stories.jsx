import AgentEditorModal from "./AgentEditorModal.jsx";
import { UiScope } from "../design-system/story-decorator.jsx";
import { BUILTIN_AGENT_PROFILES } from "../tools/agentProfiles.js";

const meta = {
  title: "BookmarkIt/Options/AgentEditorModal",
  component: AgentEditorModal,
  decorators: [UiScope],
  parameters: { layout: "fullscreen" },
  args: {
    allProviderOptions: {
      gemini: { apiKey: "demo-key", model: "gemini-2.5-flash" },
      ollama: { baseUrl: "http://localhost:11434", model: "llama3.2" },
    },
    defaultProvider: "gemini",
    defaultProviderOptions: { apiKey: "demo-key", model: "gemini-2.5-flash" },
    onSave: () => undefined,
    onDelete: () => undefined,
    onReset: () => undefined,
    onClose: () => undefined,
  },
};

export default meta;

export const EditBuiltin = {
  args: {
    profile: BUILTIN_AGENT_PROFILES[1],
  },
};

export const LockedResearcher = {
  args: {
    profile: BUILTIN_AGENT_PROFILES[3],
  },
};

export const CreateCustom = {
  args: {
    profile: null,
  },
};
