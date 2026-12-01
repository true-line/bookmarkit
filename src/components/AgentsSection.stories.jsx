import AgentsSection from "./AgentsSection.jsx";
import { UiScope } from "../design-system/story-decorator.jsx";
import { BUILTIN_AGENT_PROFILES } from "../tools/agentProfiles.js";
import { WRITE_POLICIES } from "../tools/schema.js";

const meta = {
  title: "BookmarkIt/Options/AgentsSection",
  component: AgentsSection,
  decorators: [UiScope],
  parameters: { layout: "padded" },
  args: {
    onDefaultAgentIdChange: () => undefined,
    onEditAgent: () => undefined,
    onNewAgent: () => undefined,
  },
};

export default meta;

export const DefaultProfiles = {
  args: {
    profiles: BUILTIN_AGENT_PROFILES,
    defaultAgentId: "assistant",
  },
};

export const WithCustomProfile = {
  args: {
    profiles: [
      ...BUILTIN_AGENT_PROFILES,
      {
        id: "reading-curator",
        name: "Reading Curator",
        description: "Organizes weekend reading lists with a local Ollama model.",
        builtin: false,
        enabled: true,
        providerOverride: "ollama",
        modelOverride: "qwen2.5:7b",
        enabledToolsets: ["collection.read", "bookmarks.write", "folders.manage"],
        disabledTools: [],
        writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
        maxSteps: 6,
        customInstructions: "",
      },
    ],
    defaultAgentId: "reading-curator",
  },
};
