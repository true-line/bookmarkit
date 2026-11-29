---
"bookmarkit": minor
---

Firebase mode signs in with a passwordless email link instead of an anonymous account. The app asks for an email when there is no session, Firebase emails a one-time link, and opening it signs in — the first completed link creates the account, and the same address in another browser profile reaches the same bookmarks. An expired or already-used link lands on a purposeful screen offering a new link rather than the load-error screen, the quick-add popup points to the full app for sign-in, and `vite.config.js` wires the Firebase build (`VITE_USE_FIREBASE`, `VITE_FIREBASE_CONFIG`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_TOKEN`) from the gitignored `.env.local`, so a build without it stays local-only.
