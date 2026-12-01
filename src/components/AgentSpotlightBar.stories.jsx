import AgentSpotlightBar from "./AgentSpotlightBar.jsx";
import { UiScope } from "../design-system/story-decorator.jsx";

// #340/#399: the agent bar's Spotlight states — provider configured,
// inline agent profile selector, unconfigured override gate, and the press-time
// gate toast when no provider is configured.

const SAMPLE_AGENTS = [
  { id: "assistant", name: "Assistant", enabled: true },
  { id: "librarian", name: "Librarian", enabled: true },
  { id: "link-doctor", name: "Link Doctor", enabled: true },
  { id: "researcher", name: "Researcher", enabled: true },
];

const meta = {
  title: "BookmarkIt/Overlays/AgentSpotlightBar",
  component: AgentSpotlightBar,
  decorators: [UiScope],
  parameters: { layout: "fullscreen" },
  args: {
    onClose: () => undefined,
    onDismissNotice: () => undefined,
    onSubmit: () => Promise.resolve(),
  },
};

export default meta;

/** A provider is configured: Cmd/Ctrl+K opens the bar with the input focused. */
export const ProviderConfigured = {
  args: { open: true, noticeOpen: false },
};

/** Configured with enabled agent profiles available for on-the-fly selection. */
export const WithAgentSelector = {
  args: {
    open: true,
    noticeOpen: false,
    agents: SAMPLE_AGENTS,
    selectedAgentId: "librarian",
    onSelectAgent: () => undefined,
    providerReady: true,
  },
};

/** Active agent points at a provider override whose key/model is not configured. */
export const SelectedAgentUnconfigured = {
  args: {
    open: true,
    noticeOpen: false,
    agents: SAMPLE_AGENTS,
    selectedAgentId: "link-doctor",
    onSelectAgent: () => undefined,
    providerReady: false,
  },
};

/** No provider: the shortcut answers with the gate toast instead of a field. */
export const ProviderMissing = {
  args: { open: false, noticeOpen: true },
};
