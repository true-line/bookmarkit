---
"bookmarkit": patch
---

Fix Firebase mode corrupting the bookmarks it creates: the create form's transient `id: null` was stored into Firestore and then read back over the document's real id, so edits duplicated the bookmark and deletes failed. The Firestore document id is now always the bookmark's identity — no write stores an `id` field, and documents written before the fix read back with their real id, so delete and edit work again without a migration.
