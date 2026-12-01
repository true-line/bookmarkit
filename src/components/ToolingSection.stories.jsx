import ToolingSection from "./ToolingSection.jsx";
import { UiScope } from "../design-system/story-decorator.jsx";

const meta = {
  title: "BookmarkIt/Options/ToolingSection",
  component: ToolingSection,
  decorators: [UiScope],
  parameters: { layout: "padded" },
  args: {
    onToggleEnabled: () => undefined,
    onConfigure: () => undefined,
  },
};

export default meta;

export const OffByDefault = {
  args: {
    webMcpAvailable: true,
    webMcpEnabled: false,
    registeredToolCount: 0,
  },
};

export const ActiveReadOnly = {
  args: {
    webMcpAvailable: true,
    webMcpEnabled: true,
    registeredToolCount: 6,
  },
};

export const BrowserUnavailable = {
  args: {
    webMcpAvailable: false,
    webMcpEnabled: false,
    registeredToolCount: 0,
  },
};
