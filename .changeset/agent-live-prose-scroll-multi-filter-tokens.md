---
"bookmarkit": patch
---

Keep `AgentPlan` and its collapsible step trace bounded and internally scrollable so long runs never cover the bookmark list; surface live `onStepFinish` agent prose, per-step match/filter details, `maxSteps` notices, and per-run/session token usage; and add declarative multi-term OR (`anyQueries`), `excludeQueries`, `includeAnyTags`, and explicit `ids` shelf filtering to `bookmarks_search` and `view_set_agent_filter`.
