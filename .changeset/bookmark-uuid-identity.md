---
"bookmarkit": minor
---

Every bookmark now carries a stable `uuid` in its metadata — minted on create, kept on imports and undo restores, and backfilled on read for bookmarks that predate it. It is the groundwork for cloud sync (#409): Chrome's own bookmark ids differ from device to device, so the sync layer will key cloud documents on this id instead. No visible behavior changes yet.
