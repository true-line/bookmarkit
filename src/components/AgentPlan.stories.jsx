import AgentPlan from "./AgentPlan.jsx";
import { UiScope } from "../design-system/story-decorator.jsx";
import { ERROR_CODES, errorResult, okResult } from "../tools/schema.js";

const meta = {
  title: "BookmarkIt/Workspace/AgentPlan",
  component: AgentPlan,
  decorators: [UiScope],
  parameters: { layout: "padded" },
  args: {
    onCancel: () => undefined,
    onDismissRun: () => undefined,
    onClearFilter: () => undefined,
  },
};

export default meta;

export const Running = {
  args: {
    running: true,
    agentName: "Librarian",
    run: {
      query: "find react docs",
      agentId: "librarian",
      text: "",
      steps: [
        {
          stepIndex: 0,
          toolName: "bookmarks_search",
          status: "ok",
          result: okResult({ total: 4 }),
        },
      ],
      error: null,
      partial: false,
      aborted: false,
    },
    onClearFilter: undefined,
  },
};

export const MultiStepTrace = {
  args: {
    running: false,
    agentName: "Librarian",
    run: {
      query: "organize untagged docs",
      agentId: "librarian",
      text: "Found 3 untagged React bookmarks and staged folder assignments for review.",
      steps: [
        {
          stepIndex: 0,
          toolName: "bookmarks_search",
          status: "ok",
          result: okResult({ total: 3 }),
        },
        {
          stepIndex: 1,
          toolName: "bookmarks_organize",
          status: "ok",
          result: okResult({ status: "proposed", count: 3 }),
        },
      ],
      error: null,
      partial: false,
      aborted: false,
    },
    onClearFilter: undefined,
  },
};

export const ConversationalReply = {
  args: {
    running: false,
    agentName: "Researcher",
    run: {
      query: "summarize reading stats",
      agentId: "researcher",
      text: "You have 42 saved bookmarks: 18 in Engineering, 14 in Design, and 10 untagged.",
      steps: [
        {
          stepIndex: 0,
          toolName: "bookmarks_stats",
          status: "ok",
          result: okResult({ total: 42 }),
        },
      ],
      error: null,
      partial: false,
      aborted: false,
    },
    onClearFilter: undefined,
  },
};

export const PartialError = {
  args: {
    running: false,
    agentName: "Link Doctor",
    run: {
      query: "check broken links",
      agentId: "link-doctor",
      text: "",
      steps: [
        {
          stepIndex: 0,
          toolName: "links_sweep_control",
          status: "ok",
          result: okResult({ status: "started" }),
        },
        {
          stepIndex: 1,
          toolName: "links_find_archive",
          status: "error",
          result: errorResult(ERROR_CODES.EXECUTION_ERROR, "Network request timed out."),
        },
      ],
      error: { category: "network", message: "The provider stopped responding." },
      partial: true,
      aborted: false,
    },
    onClearFilter: undefined,
  },
};

export const Aborted = {
  args: {
    running: false,
    agentName: "Assistant",
    run: {
      query: "tag old articles",
      agentId: "assistant",
      text: "",
      steps: [
        {
          stepIndex: 0,
          toolName: "bookmarks_search",
          status: "ok",
          result: okResult({ total: 12 }),
        },
      ],
      error: null,
      partial: false,
      aborted: true,
    },
    onClearFilter: undefined,
  },
};

export const ActiveFilterProjection = {
  args: {
    steps: [
      { action: "searchBookmarks", parameters: { searchTerm: "react" } },
      { action: "filterByRating", parameters: { minRating: 4 } },
    ],
    error: false,
  },
};

export const LongScrollableTraceAndTokens = {
  args: {
    running: false,
    agentName: "Assistant",
    sessionUsage: { inputTokens: 3200, outputTokens: 640, totalTokens: 3840 },
    steps: [
      {
        action: "searchAnyBookmarks",
        parameters: { terms: ["music", "concert", "guitar", "piano"] },
      },
    ],
    run: {
      query: "show me all music related bookmarks",
      agentId: "assistant",
      text: "Filtered your shelf to 6 music, concert, and instrument bookmarks.",
      usage: { inputTokens: 1120, outputTokens: 210, totalTokens: 1330 },
      steps: Array.from({ length: 18 }, (_, i) => ({
        stepIndex: i,
        toolName: i < 17 ? "bookmarks_search" : "view_set_agent_filter",
        args: { anyQueries: ["music", "concert", "guitar"] },
        status: "ok",
        result: okResult(i < 17 ? { total: i + 1 } : { matchedCount: 6 }),
      })),
      error: null,
      partial: false,
      aborted: false,
    },
  },
};
