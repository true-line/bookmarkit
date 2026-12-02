---
"bookmarkit": patch
---

Show a live Cloud Sync status/progress bar (`CloudSyncBar`) during sync activity and stream pulled/adopted bookmarks incrementally to the UI via chunked `bulkAdd` writes and bounded-latency subscriber flushes. Also preserve explicit `patch.createdAt` updates and record tombstones when the `bookmarkit` Chrome folder is deleted directly.
