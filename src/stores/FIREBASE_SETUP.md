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

**Preview / non-extension origin (development & tests)**: the round trip rides
directly on the page's own origin.

1. Wizard step 2 calls the cloud store's `sendSignInLink(email)`, saving the
   address under `bookmarkit.signin.email` and setting `{ url: <this page's
index.html>, handleCodeInApp: true }`.
2. Firebase emails the link, checks `continueUrl` against Authorized domains,
   and redirects back to the page.
3. On arrival, `init()` completes `signInWithEmailLink(auth, email,
location.href)` and clears the saved email.

Two console toggles gate live testing (not the code): **Email link
(passwordless) sign-in** under Authentication → Sign-in method → Email/Password
(the provider itself must be on, even though no password is used), and the
extension's `<extension-id>.chromiumapp.org` domain (or local preview origin when
developing) under Authorized domains.

`init()` can stop short of an open collection in exactly two ways, both signals
for the Cloud Sync overlay rather than failures:

- `store/sign-in-required` — no session and no link in the URL. Chrome bookmarks
  stay live and usable (including direct Quick Add saves), while the app displays
  a non-blocking notice pointing to wizard step 2 and nothing is written to Firestore.
- `store/sign-in-link-refused` — the link could not be completed (expired,
  already opened, or issued to another address), with the provider's error as
  `cause`. Staged connections clear `bm_store_draft`; existing connections notify
  through the banner/wizard so the user can send a fresh link.

While a signal stands, the overlay keeps its auth observer registered, so a
session arriving in another tab immediately adopts legacy docs (if any), starts
`syncEngine`, and begins mirroring without a reload. `signOut()` ends the
session.

## Runtime connection (#360, #409)

Cloud Sync configuration persists in `bm_store` (and `bm_sync_enabled`) through
`utils/extensionStorage.js` (`chrome.storage.local` in the extension), read by
SDK-free `resolveCloudSyncTarget()` before dynamically importing Firebase chunks.
A connection configured from Options → Storage & Firebase Sync → Configure
Firebase Sync overrides build-time `.env.local` defaults. The setting holds
`{ type: "firebase", firebaseConfig, appId }` — never a credential.

The wizard stages a connection as `bm_store_draft` before sending the email
link, proves Firestore access after sign-in completes, promotes `bm_store_draft`
→ `bm_store` and sets `bm_sync_enabled: "true"`, adopts any pre-#409 non-UUID
Firestore documents into Chrome's local composite, and then starts `syncEngine`.
Pre-#409 `bm_store` Firebase entries with unset `bm_sync_enabled` auto-upgrade
onto the sync overlay. **Pause sync** / **Resume sync** toggles
`bm_sync_enabled`, and **Disconnect** clears `bm_store`/`bm_store_draft`
without deleting local or Firestore bookmarks.

Deletions under Cloud Sync are written to `artifacts/{appId}/users/{uid}/bookmarks/{uuid}`
as tombstone docs (`{ uuid, deleted: true, deletedAt, updatedAt }`) paired with
local 30-day `bm_tombstones` tracking (`syncTombstones.js`), and concurrent
edits merge per field via `syncMerge.js`. Because deletions reuse the
`bookmarks` collection under `users/{uid}`, `firestore.rules` protects tombstones
with the same owner-only rule.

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
