import WebMcpConfigModal from "./WebMcpConfigModal.jsx";
import { UiScope } from "../design-system/story-decorator.jsx";
import { WRITE_POLICIES } from "../tools/schema.js";

const meta = {
  title: "BookmarkIt/Options/WebMcpConfigModal",
  component: WebMcpConfigModal,
  decorators: [UiScope],
  parameters: { layout: "fullscreen" },
  args: {
    onSave: () => undefined,
    onClose: () => undefined,
  },
};

export default meta;

export const SafeDefaults = {
  args: {
    webMcpToolsets: ["collection.read"],
    webMcpDisabledTools: [],
    webMcpWritePolicy: WRITE_POLICIES.READ_ONLY,
  },
};

export const ElevatedToolsAndPropose = {
  args: {
    webMcpToolsets: ["collection.read", "bookmarks.write", "maintenance.health"],
    webMcpDisabledTools: ["bookmarks_delete"],
    webMcpWritePolicy: WRITE_POLICIES.PROPOSE_ONLY,
  },
};
