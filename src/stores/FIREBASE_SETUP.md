# Firebase Setup for BookmarkIt

## Sign-in

The account is **passwordless** (#369), signed in through
`firebase/auth/web-extension` — the entry point Firebase documents for code running
in an extension — and drives the optional Cloud Sync overlay over Chrome's local
bookmarks store (#409; standalone web-only Firebase store mode is retired). No
anonymous sign-in exists on any shipped path (`allowAnonymous` is an explicit
opt-in the tests make), and no password is ever asked for or stored: the user
types an email, Firebase emails a one-time link, and clicking it returns to the
app and signs in. When sign-in is pending or refused, Chrome bookmarks remain
live locally and a non-blocking banner offers one-click re-authentication. The
first completed link creates the account.

Both extension and dev-origin preview contexts complete sign-in on arrival in
`init()`; only the `continueUrl` and the extension's callback handoff differ,
because Chrome blocks web-origin redirects to `chrome-extension://` URLs
(`about:blank#blocked`):

**Extension** (`src/stores/signInFlow.js` + `public/background.js`):

1. `sendSignInLink(email)` saves the address under `bookmarkit.signin.email`
   (in `signIn.js` — deliberately not the SDK's web-localStorage default) and
   calls `sendSignInLinkToEmail` with
   `{ url: "https://<extension-id>.chromiumapp.org/index.html", handleCodeInApp: true }`.
2. Firebase emails the link. Clicking it opens the project's own action handler
   (`https://<projectId>.firebaseapp.com/__/auth/action`), which checks
   `<extension-id>.chromiumapp.org` against Authorized domains and redirects the
   tab to `https://<extension-id>.chromiumapp.org/index.html?...`.
3. `public/background.js` listens on `chrome.tabs.onUpdated` and
   `chrome.tabs.onCreated` (using the manifest's existing `https://*/*` host
   permission — no `tabs`/`identity` permission, no `web_accessible_resources`,
   and no hosted intermediary). When a tab navigates to this extension's own
   `chromiumapp.org` address with `mode=signIn`, `oobCode`, and `apiKey`, the
   worker calls `chrome.tabs.update` to hand the tab directly to
   `chrome-extension://<extension-id>/index.html?...` with the query parameters
   intact.
4. On arrival in `index.html`, `init()` sees
   `isSignInWithEmailLink(location.href)`, reads the saved address, completes
   with `signInWithEmailLink(auth, email, location.href)`, scrubs the consumed
   query parameters via `history.replaceState`, and clears the saved email.

**Web**: the round trip rides directly on the app's own origin.

1. The sign-in screen's one action calls the store's `sendSignInLink(email)`.
   The store saves the address under `bookmarkit.signin.email` and calls
   `sendSignInLinkToEmail` with `{ url: <this page's index.html>,
handleCodeInApp: true }`.
2. Firebase emails the link. It opens the project's own action handler, which
   checks the `continueUrl` against the project's authorized domains and
   redirects to the app's page.
3. On the load that lands back in the app, `init()` sees
   `isSignInWithEmailLink(location.href)`, reads the saved address, and
   completes with `signInWithEmailLink(auth, email, location.href)`. The store
   then opens as usual and the saved address is cleared.

Two console toggles gate live testing (not the code): **Email link
(passwordless) sign-in** under Authentication → Sign-in method → Email/Password
(the provider itself must be on, even though no password is used), and the
app's origin under Authorized domains — `<extension-id>.chromiumapp.org` for
the extension, the web build's own origin for the web target.

init() can stop short of an open collection in exactly two ways, both signals
for the app rather than failures:

- `store/sign-in-required` — no session and no link in the URL. The app shows
  its sign-in screen and nothing is written.
- `store/sign-in-link-refused` — the link could not be completed (expired,
  already opened, or issued to another address), with the provider's error as
  `cause`. The saved address is kept so the refusal screen can name it; the
  next `sendSignInLink` overwrites it. The app never routes either signal to
  the load-error screen, whose retry could not succeed.

While a signal stands, the store keeps its auth observer registered, so a
session that arrives by another route — the link completing in another tab, or
the SDK restoring one — still opens the collection and announces it to
subscribers without a reload. `signOut()` ends the session; surfacing it in the
UI is part 2 of #360.

## Runtime connection (#360)

The store a session opens is chosen at runtime, not only at build time:
`useBookmarkStore` reads `bm_store` (through `utils/extensionStorage.js`, local
area only) before the factory, and a store connected from Options → Storage →
Configure Firebase Sync takes precedence over the build-time `.env.local`
default. The setting holds `{ type, firebaseConfig, appId }` — the web app
config travels with it, never a credential.

The wizard stages a connection as `bm_store_draft` before the link goes out,
so the load that lands back in the app completes the round trip with the right
project, and the hook promotes the draft to the committed choice only after
sign-in and a first read have succeeded. A refused link or a refused read
clears the draft, leaves the previous store active, and names the cause. Into
an empty adopted store the previous collection uploads automatically; a
non-empty one stops the flow and asks. Switching or disconnecting re-runs the
open against the fresh choice and tears the old store down first (#19); the
store being left is only ever read.

The collection segment (`appId`) of a runtime connection is the Firebase
project id; build-time deployments keep `VITE_FIREBASE_APP_ID`. Two Firebase
apps can be alive in one page — the adopted store and the one being left —
because `initializeApp` names each app after its project, which is what makes
the merge read possible without Firebase's duplicate-app error.

## Rules deployment

The repository ships `firestore.rules` (wired by `firebase.json`): each signed-in
account may read and write only its own `artifacts/{appId}/users/{uid}` subtree,
and everything outside it — root included — is closed. Deploy with
`firebase deploy --only firestore`, or paste the rules text into Firebase
console → Firestore → Rules; the wizard's config step carries the text, a copy
button, and the console link, because a first read refused by rules is the most
likely failure of a new connection. The files are content-tested in
`src/workflows/storeRules.test.js` so the security shape cannot rot quietly.

## Reads and ordering

`firebaseStore.js` reads the whole bookmark collection — it does not send an
`orderBy()` query — and sorts in memory: `position` ascending, documents
without a `position` last, then `title` (case-insensitive).

This is deliberate (#358): Firestore's `orderBy()` is also an existence filter —
from [Order and limit data](https://firebase.google.com/docs/firestore/query-data/order-limit-data),
"The result set will not include documents that do not contain the given
field." `create()` and `bulkAdd()` write no `position` field, so an ordered
query would silently hide exactly the bookmarks they had just written. Fetching
everything avoids that trap, needs no composite index (a multi-field
`orderBy()` query would require one, and Firestore rejects the query with an
error linking to the console until it exists), and costs nothing extra since
the app renders the collection in full.

Ordering writes are position-only (#359): `reorderBookmarks()` sets each
document's `position` and nothing else, so "Date modified" survives a sort the
way it does when the Chrome store's reorder is a `chrome.bookmarks.move`. A
sort maps the agent plan's `folder` key onto the stored `folderId` field and
compares the two timestamps as instants — semantics shared with the local
stores through `bookmarkSort.js`, so both backends cannot disagree. A bulk
write is also one notification, whatever the batch count: while a write is
committing its 500-operation chunks the snapshot subscription holds still, and
the finished collection is read and announced once at the end.

## Offline Persistence

`firebaseStore.init()` enables IndexedDB-based offline persistence via
`enableIndexedDbPersistence(db)`. This caches the bookmark collection locally
so the app loads instantly on repeat visits without a network round-trip.

**Known limitations:**

- Offline persistence only works in one browser tab at a time. If multiple tabs
  are open, only the first will have persistence enabled (others log a warning).
- Some older browsers do not support IndexedDB and will silently fall back to
  online-only mode.
