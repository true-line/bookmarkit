---
"bookmarkit": minor
---

Connect your own Firebase project from Options, without rebuilding. Storage & Firebase Sync in Options shows the active store and opens the three-step wizard — paste or enter the project's web app config (validated before anything is stored), sign in with the passwordless email link, and review the merge: an empty cloud store adopts this browser's collection automatically, one that already holds bookmarks stops and asks. The connection becomes active only after the sign-in link completes and a first read succeeds — a refused link or a refused read leaves the previous store active and names the cause — and Disconnect returns to This device without deleting anything from the cloud store. The repository now ships Firestore rules (one account per subtree, everything else closed) with `firebase.json` for the CLI, and the web build without extension APIs shows a purposeful screen offering the two ways to get a working store instead of a raw error.
