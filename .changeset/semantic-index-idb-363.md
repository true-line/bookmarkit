---
"bookmarkit": patch
---

The semantic search index moved to IndexedDB, and a refused save is reported instead of swallowed (#363). The index had been one JSON value in extension storage, whose 10 MiB quota fit roughly 540 bookmarks on the OpenAI default — past it the save failed quietly and every later session re-embedded the whole library. The index now lives in IndexedDB, which has no comparable quota, with the old store kept as fallback and migration path; when every store refuses the write, the app says so once and stays quiet until a save lands.
