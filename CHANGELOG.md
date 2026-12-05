# bookmarkit

## 0.24.0

### Minor Changes

- 463d613: Add a standalone web build that keeps bookmarks in the browser and supports file import, export, editing, and undo without an extension or account.

## 0.23.2

### Patch Changes

- f63d611: Keep `AgentPlan` and its collapsible step trace bounded and internally scrollable so long runs never cover the bookmark list; surface live `onStepFinish` agent prose, per-step match/filter details, `maxSteps` notices, and per-run/session token usage; and add declarative multi-term OR (`anyQueries`), `excludeQueries`, `includeAnyTags`, and explicit `ids` shelf filtering to `bookmarks_search` and `view_set_agent_filter`.

## 0.23.1

### Patch Changes

- 5e0f40e: Show a live Cloud Sync status/progress bar (`CloudSyncBar`) during sync activity and stream pulled/adopted bookmarks incrementally to the UI via chunked `bulkAdd` writes and bounded-latency subscriber flushes. Also preserve explicit `patch.createdAt` updates and record tombstones when the `bookmarkit` Chrome folder is deleted directly.

## 0.23.0

### Minor Changes

- dea971c: Rework storage setup into a Firebase Cloud Sync wizard over Chrome's local bookmarks store, adopt pre-#409 non-UUID cloud bookmarks during initial sync, keep Chrome bookmarks usable when cloud sign-in is pending, and retire standalone Firebase store mode (#409 phase 3).
- 6ac386b: Complete Chrome-first Firebase Cloud Sync (#409 phase 4): propagate offline and multi-device deletions via 30-day tombstones, resolve concurrent multi-device edits with 3-way field-level merging, remove remaining store-selection fallbacks, and update documentation for sync-only Firebase.

### Patch Changes

- 643d9db: Refuse empty parsed imports when "Replace all existing bookmarks" is selected so malformed or empty files can never wipe the local collection (#412).

## 0.22.0

### Minor Changes

- a3687e5: Upgrade built-in agent engine to multi-step Vercel AI SDK tool calling over the canonical tool registry with `<bookmark_data>` containment, non-tool local model fallback, configurable built-in agent profiles (`assistant`, `librarian`, `link-doctor`, `researcher`), and persisted WebMCP toolset configuration (`useAgentConfig`).
- 10978d2: Add decomposed Options sections and sub-dialogs for configuring built-in/custom agent profiles (`AgentsSection`, `AgentEditorModal`) and granular WebMCP browser agent toolsets and write guardrails (`ToolingSection`, `WebMcpConfigModal`).
- 789fcc7: Upgrade `AgentSpotlightBar` with an inline agent profile selector and upgrade `AgentPlan` to display live tool-calling status with a Stop control, collapsible step traces, plain-text replies, and an independent Clear agent filter button.

## 0.21.0

### Minor Changes

- bc9def7: Every bookmark now carries a stable `uuid` in its metadata — minted on create, kept on imports and undo restores, and backfilled on read for bookmarks that predate it. It is the groundwork for cloud sync (#409): Chrome's own bookmark ids differ from device to device, so the sync layer will key cloud documents on this id instead. No visible behavior changes yet.
- c32fa39: Add the `maintenance.health` and `settings.manage` capability toolsets to the canonical tool registry (#397), exposing duplicate review, link sweep control, archive lookups, untrusted page-metadata fetches, weekly digests, AI organize proposals, and non-secret appearance/model settings without leaking or mutating credentials or security policies.
- f660eaf: Extract the `AppController` facade and canonical tool registry (`src/tools/`) with `collection.read`, `ui.navigation`, and `views.manage` toolsets, and expand WebMCP's default read-only surface (`bookmarks_search`, `bookmarks_get`, `bookmarks_stats`, `folders_list`, `tags_list`, `app_get_state`).
- 7a30cb5: Add the `bookmarks.write`, `folders.manage`, and `import_export` capability toolsets to the canonical tool registry (#396), routing all mutations through `useAppController` with proposal-first review modals, duplicate/URL safety checks, and undo support.

### Patch Changes

- f621c5d: Fix Firebase mode corrupting the bookmarks it creates: the create form's transient `id: null` was stored into Firestore and then read back over the document's real id, so edits duplicated the bookmark and deletes failed. The Firestore document id is now always the bookmark's identity — no write stores an `id` field, and documents written before the fix read back with their real id, so delete and edit work again without a migration.

## 0.20.3

### Patch Changes

- 7c164bc: The semantic search index moved to IndexedDB, and a refused save is reported instead of swallowed (#363). The index had been one JSON value in extension storage, whose 10 MiB quota fit roughly 540 bookmarks on the OpenAI default — past it the save failed quietly and every later session re-embedded the whole library. The index now lives in IndexedDB, which has no comparable quota, with the old store kept as fallback and migration path; when every store refuses the write, the app says so once and stays quiet until a save lands.

## 0.20.2

### Patch Changes

- 2dd3da7: The header's controls now keep the stylesheet's promises (#368). The segmented view selector sat below the 44px touch floor on narrow viewports and coarse pointers — its buttons stayed 28px tall where every control is promised to be a 44px target; the floor now covers it, standing beside (and after) the 28px desktop reading in index.css, where the cascade keeps it in the app and in Storybook alike. The Import/Export action also had two accessible names — "Import/Export" on the header's button, "Import / Export" on the rail's and the drawer's row — so a voice-control user could reach only one of the three entrances; the header button now uses "Import / Export", as does the help tip and the README that named it.
- 42b503d: The header hint now describes the gestures that actually happen (#364). Since #191 made the Shift variants edit, the hint still claimed "Shift+click to open, double-click or E to edit" — the reverse of the selection hook's behavior. It now reads "Click to select, click again or double-click to open, Shift+click or E to edit."
- 2b48cd6: The header no longer duplicates the drawer's maintenance actions on small windows (#367). Below `lg` — where the navigation drawer's footer already holds Check Links, Remove Duplicates, Import / Export and Options — the header's action strip keeps only what has no second home: the contextual clear-search and, above the 40rem line, the view selector. Under 40rem every bookmark view renders one column anyway, so the selector leaves the strip there too; at phone widths the header is the mobile mockup's — top bar and filter row, no strip, and no controls scrolling sideways with the scrollbar hidden. On `lg` windows and up the header is unchanged.
- 2d9757e: Idle states no longer read as lookups that already failed (#366). Options → Model claimed "The endpoint returned no models" the moment the dialog opened, before any request had gone out; the hint now reads "Enter your API key, then Refresh — or type the model id." until a model-list ask has concluded for exactly the staged options, and keeps the failure sentence for an ask that genuinely came back empty. The Broken Links page showed "No archived copy found" on every row before the archive had been asked; a row now reads "Not looked up yet" until its first lookup, and "No archived copy found" only once an ask about that link answered empty. That ask is tracked per address, not per bookmark: editing a bookmark to a new address un-asks it, so the row reads idle again and the next Find Archive Snapshots asks about the address it actually has.
- a972126: Right-clicking a link now titles the bookmark with the link's own text (#365). The context-menu handler used the page's text selection as the link's title, so a link right-clicked with nothing selected got no title (the popup fell back to the address) and unrelated text selected elsewhere on the page became the bookmark's title. Chrome's context-menu event never carries a link's text, so quick-add now reads the clicked frame once — at the menu click — for the anchor pointing at the link's address and uses its text; the selection is never used, and a link whose anchor cannot be found keeps the address fallback. This adds the `scripting` permission: the lookup is the only code BookmarkIt runs in a page, and it runs only on that menu click.

## 0.20.1

### Patch Changes

- 739c5f7: Firebase passwordless email-link sign-in now returns directly to the Chrome extension via `https://<extension-id>.chromiumapp.org/index.html` without an intermediary service. Because Chrome blocks web-origin redirects to `chrome-extension://` URLs (`about:blank#blocked`), the extension sends `https://<extension-id>.chromiumapp.org/index.html` as the `continueUrl` and the background service worker intercepts that return navigation and hands the tab straight to `chrome-extension://<extension-id>/index.html` with the sign-in parameters intact.

## 0.20.0

### Minor Changes

- 319052d: Connect your own Firebase project from Options, without rebuilding. Storage & Firebase Sync in Options shows the active store and opens the three-step wizard — paste or enter the project's web app config (validated before anything is stored), sign in with the passwordless email link, and review the merge: an empty cloud store adopts this browser's collection automatically, one that already holds bookmarks stops and asks. The connection becomes active only after the sign-in link completes and a first read succeeds — a refused link or a refused read leaves the previous store active and names the cause — and Disconnect returns to This device without deleting anything from the cloud store. The repository now ships Firestore rules (one account per subtree, everything else closed) with `firebase.json` for the CLI, and the web build without extension APIs shows a purposeful screen offering the two ways to get a working store instead of a raw error.
- b8f18f4: Firebase mode signs in with a passwordless email link instead of an anonymous account. The app asks for an email when there is no session, Firebase emails a one-time link, and opening it signs in — the first completed link creates the account, and the same address in another browser profile reaches the same bookmarks. An expired or already-used link lands on a purposeful screen offering a new link rather than the load-error screen, the quick-add popup points to the full app for sign-in, and `vite.config.js` wires the Firebase build (`VITE_USE_FIREBASE`, `VITE_FIREBASE_CONFIG`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_TOKEN`) from the gitignored `.env.local`, so a build without it stays local-only.

### Patch Changes

- f051d61: The AI SDK chunk no longer loads at startup. `manualChunks`'s object form anchored Rollup's shared CommonJS interop helper at the top of `ai-vendor`, so the shared chunk statically depended on it and both entry points shipped a `modulepreload` for 795 KB the quick-add popup never calls. `vite.config.js` now uses the function form, keeping `ai-vendor`, `three`, and the Firebase chunks reachable only through their dynamic imports, and a new build gate (`scripts/check-chunk-laziness.mjs`, run by `build:chrome`) fails the build if a lazy chunk becomes statically reachable from an entry again.
- 5ed33a4: Firebase mode answers a sort and a bulk write the way the local stores do (#359). Sorting by folder compared the agent plan's `folder` key against the stored field, which is `folderId`, so every value was undefined and the order never changed; the two timestamps sorted by their spelling instead of their instant. The sort comparator is now shared with the local stores. A bulk write notified subscribers once per committed 500-operation batch — a 1,200-bookmark import announced itself three times, twice only partly done — and now notifies once, when the whole write is finished, as DESIGN.md already required. Reordering stamped `updatedAt` onto every bookmark it positioned, so "Date modified" no longer survived a sort in Firebase mode; it now writes positions only.

## 0.19.1

### Patch Changes

- 440303e: The local store finds the bookmarks bar by what it is, not by hardcoded id or English title (#373). Chrome 134 marks special folders with `folderType`, and current fresh profiles no longer give the bar node id `"1"` (one install observed ids `"5"` and `"6"`) nor the exact `"Bookmarks bar"` title the store matched — so `ensureRootFolder` hit an undefined node and every page of a freshly installed extension died on init. The bar is now located by `folderType` first (preferring the local copy over an account-synced one), then the legacy id/title markers, then the root's first child, and a tree without one fails with a clear error instead of a bare TypeError.
- df910e7: Firebase mode keeps the bookmarks it writes (#358). Firestore's `orderBy()` is also an existence filter, so the store's ordered reads silently dropped every document without a `position` field — exactly the ones the add form's `create()` and every import through `bulkAdd()` had just written, and nothing repaired them later because reordering builds from the same list. The store now reads the whole collection and sorts in memory (position ascending, documents without a position last, then title), which also removes the composite index the ordered query required. `create()` is one write with one snapshot notification instead of two, and the Firebase setup guide describes the real read behaviour.
- a71b4eb: The options dialog's two-column provider row no longer stretches the provider select: with Ollama or LM Studio chosen, the optional key hint makes the key column taller than the provider column, and the grid's default stretch grew the select and the gap under its label with it. Fields now align to the top of the row, so the provider select keeps its normal height.
- 9ec7472: The Options status pill now verifies the provider instead of trusting the toggle: besides the asks' readiness rule (#349), the staged configuration needs a chosen model, a well-formed endpoint, and the modal's own model-list probe concluded for exactly the staged options. An unreachable local server, a refused key, or a half-finished configuration reads "Provider unavailable" or stays neutral — it can no longer show an active provider that cannot actually serve a request. While the probe is concluding, the pill reads "Checking provider…", and a locked session keeps its neutral dot as well as its label.

## 0.19.0

### Minor Changes

- e256ad8: The navigation sidebar folds. From `lg` up the rail carries a collapse toggle that folds it to a 64px mini rail — icon-only rows named by tooltip, Add Bookmark squared to its icon, the saved views and the folder manage switch folded away — with the width animating on the surface-enter motion while the shell, the fixed header and the toast dock fold with it. The fold persists across sessions; the navigation drawer never collapses.
- 7251941: The agent ask leaves the filter strip and returns as a Spotlight-style overlay: **Cmd/Ctrl+K** summons a bottom-centered command bar with the input focused — Escape and the scrim close it under the shared dialog contract, restoring focus — and without a configured provider the shortcut answers with an error toast instead of a field, moving the provider gate to press time. The header's gated search field retires, the summon works out of whatever field the user is already typing in, and the help modal documents the shortcut.

### Patch Changes

- 0e2c37b: The Options dialog's active-provider pill now applies the same readiness rule as the AI asks: with no provider configured it reads "No active provider" with a neutral dot instead of claiming a provider is active, and it flips to "Active: {provider}[ / {model}]" as soon as the staged configuration would actually run. A locked session reads "Provider locked — unlock to use" — the unlock pass-through exists to reach the unlock prompt, not as evidence that the staged provider is ready.

## 0.18.0

### Minor Changes

- fd4ff1e: Stories for every application component under the shared theme/direction decorator, and the accessibility/RTL sweep: the folder tree mirrors with logical properties, review-dialog row titles read their own direction, the settings' checkbox rows join the 44px coarse-pointer floor, and the review footer count announces its changes.
- 0218d7e: The filter row's parity items from the mockup: an "Unrated" pick in the rating filter (also in the shell's compact row, and carried by saved views), the result count as a polite live region in the tabular style, and sort labels aligned to the mockup ("Recently added", "Title (A–Z)").
- 6ff16be: Mobile adaptations for Options and Import & Export: settings now draft until **Done** (**Reset** reverts; closing, Escape or the sheet's back arrow discards, while key clearing, encryption and theme uploads stay immediate), and below `lg` both dialogs become full-page sheets — a back bar over the same body, a sticky Reset/Done footer for Options, and the import/export app bar naming the library's size. The confirm card's choice rows join the 44px coarse-pointer floor.

## 0.17.0

### Minor Changes

- ee1d8ec: The options modal's appearance section gains the mockups' missing settings: a
  **System default** theme that follows your system's light/dark appearance
  live, built-in **Dark (Slate)** and **High Contrast** palettes, a **Reduce
  motion** toggle that forces the transition collapse even when the OS doesn't
  ask for it, and a chosen-file status beside the custom-theme picker.
- 621f6a6: Every bookmark card carries its own Edit pencil (`aria-label="Edit <title>
bookmark"`), the title wears the mockups' label-lg scale, and below `lg` the
  card shows the mobile mockup's meta — the folder chip, `#`-prefixed tag chips,
  and **Unrated** where a rating would sit.
- 701daf4: Import and export Markdown link lists (`bookmarks.md`), and decide skip-existing
  on the import confirmation: "Skip URLs already in library" is checked by
  default, the count you approve reflects the choice, skipped bookmarks are named,
  and an import that would add nothing cannot be confirmed. Export buttons now
  read "Export JSON" / "Export HTML" / "Export Markdown", and the confirmation
  names the chosen file.
- 8230baa: Legal footers and copy alignment: the Help dialog gains the version/license
  line with Privacy Policy and Licenses links, Options gains an "About, Privacy
  & Licensing" section with the same links, the empty shelf's CTAs read
  "Add First Bookmark" / "Import Bookmarks", and dialog close controls, the
  folder field's placeholder/hint, and the help example chips align with the
  mockups where the real agent syntax allows.

## 0.16.0

### Minor Changes

- 1242f99: Duplicate removal is no longer all-or-nothing. "Remove Duplicates" now opens a review dialog — the mockup's duplicate-review screen — where every pair is a row of its own: both copies side by side, the survivor wearing the reason it survived (its tags, rating, or notes), and a provenance chip saying whether the rule caught the match or the LLM proposed it. Each pair keeps or removes on its own, the footer counts the selection live, and Remove writes only the pairs left ticked — still one store write, still one undo entry. The rule's exact-URL pairs and the model's near-duplicate pairs land in the same dialog, rule rows first, and the default selection is the same proposal the old confirm dialog made.
- d14d44e: Broken links can be dealt with one card at a time, and the view says how fresh its verdicts are. Every row in **Link Health & Archive Recovery** now carries its own **Edit URL** — the ordinary edit form for that link — and **Wayback**, which asks the Internet Archive about just that row on the same paced, capped run as the batch button (a row with a snapshot staged already shows no Wayback; the archive is contacted only on a press, and the URL-check boundary is unchanged — still public http(s) only, still no redirects followed, still answered by the extension's service worker). The header gains the mobile mockup's status banner ("N bookmarks returned HTTP errors or timeouts.") and a freshness line — "Last scan 2 hours ago" — backed by a persisted last-sweep timestamp, written as each sweep batch lands and read before any sweep runs. Below `lg` the Broken Links row now opens the mockup's full-page sheet instead of the broken-only filter: a back bar over the flagged count and the scan's freshness, **Re-check** in the bar, the same banner and cards with their per-card actions, and **Apply Selected (n)** in the footer — the review contract unchanged, one undo however many links are re-pointed. The sheet closes itself before the edit form opens, so the two never stack.
- bce5a7f: Link health is a workspace view. On windows from `lg` up, **Broken Links** in the sidebar opens the broken-links mockup's **Link Health & Archive Recovery** page beside the navigation rail instead of narrowing the list: the sweep's summary ("N checked · M unreachable") with **Re-check Links** in the header, and each unreachable link as a row — the failure named in words on a status chip ("HTTP 404", "DNS Unreachable", "Timeout"), the dead address struck through, and the archive's proposed snapshot beside it. Proposals review in place with the dialog's contract — every snapshot starts selected, nothing writes until **Apply Selected (n)**, and accepting is one undo — while **Find Archive Snapshots** asks the archive about the collection's dead links, only once pressed, on the same paced run as before. The check now keeps _why_ a link failed (`urlStatusReason`), cleared when a link recovers or passes; the review dialog shows that detail in its diff, and the URL-check boundary is unchanged — still public http(s) only, still no redirects followed, still answered by the extension's service worker. Below `lg` the Broken Links row keeps the broken-only filter, and the header's **Find Archived Copies** dialog flow is unchanged.
- 4419351: The rating input is part of the design system, and the whole app sits inside its scope. Rating stars in the edit form and the quick-add popup now come from `src/design-system` with the mockup's anatomy: 36px targets (44px on touch or narrow windows), filled stars in the theme's primary role instead of the old amber, a visible "N / 5" readout beside the stars, and a statically named group — "Bookmark rating" — whose changes the readout announces politely. The edit form's two **Suggest** buttons gain the mockup's sparkle icon, and quick-add's URL field shows the mockup's valid state — success border and check — as soon as what is typed is a saveable URL; the save still refuses what it always refused. The app itself now renders under the design system's `.ui-root`, so the spec's body typeface and the shared 2px focus ring hold across every screen, migrated or not.
- 7f5b131: The weekly digest is a workspace view. On windows from `lg` up, **Weekly Digest** in the sidebar (or the navigation drawer) opens the weekly-digest mockup's full page beside the navigation rail instead of a modal over the list: the week's range under the title with **Show never opened** and **Triage untagged** in the header, the **Arrived this week / Settled & never opened / Needs tags** figures as a summary strip, and the week's additions as named topic clusters of bookmark rows — favicon roundel, title, URL — that open like everywhere else. The centered desktop modal retires; below `lg` the digest is still the full-page sheet with the Needs Review queue, and no write path changed — the two header actions remain the never-opened filter and the organizer's tag review.

## 0.15.0

### Minor Changes

- d61c08f: The weekly digest has its mobile sheet. On windows narrower than `lg`, opening the digest leaves the centered modal for a full-page composition: the week's **Saved / Unopened / Untagged** counts as a summary card, an **Auto-Tag** strip that hands the untagged set to the organizer exactly as the modal's triage action does, and a **Needs Review** queue that reads the never-opened and untagged sections as one deduplicated list, newest save first — every card with **Open** and a **Tag & File** action that opens the ordinary edit form, all controls at the mockup's 44px targets. No new write path: triage reviews through the same diff, Tag & File saves through the form.
- 8d01787: The Options dialog's Appearance section gains **Interface Language**. "System default" follows the browser's own language; English is the locale the catalogue ships today, and a locale appears in the select as soon as its message file lands. The choice persists to the browser and applies immediately — copy, number and date formats, and the document's `dir`, which mirrors the whole interface for right-to-left locales (the selector, the sidebar and dialogs are built on logical properties; the folder tree's indentation follows when #291's utility sweep lands).
- 4e4abc2: The navigation sidebar gains a maintenance footer: **Check Links**, **Remove Duplicates**, **Import / Export** and **Options**. The rows run the same handlers and open the same dialogs as the header strip's buttons, in the rail from `lg` up and in the navigation drawer below it — the link sweep flips its row to "Stop Check" while it runs, and the duplicate compare holds its row, exactly as the header's buttons do.

## 0.14.0

### Minor Changes

- ea463b9: Bulk edit gains polish and its mobile sheet. The desktop bar's fields have visible labels, **Delete** says how many it would hit, the rating options read "**5 stars**", a change that would land says it reverts in one undo, and **Auto-Tag** suggests tags for the selection with your LLM — only when a provider is configured, landed in the Add-tags field so it is reviewed before Apply, which stays the only write. On windows narrower than `lg`, the selection bar's **Bulk Edit** opens a full-page sheet: the selected items' preview, move-to-folder, add/remove tags, and a Danger Zone with the count, with **Cancel** and **Apply Changes** pinned to the bottom. Applying is still one write and one undo.
- 4b9a287: On windows narrower than `lg`, editing or adding a bookmark uses the mobile mockup's full-page composition instead of the centered dialog: a sticky app bar (back to bookmarks, the title over the bookmark's folder, delete) and a sticky footer with equal-width **Cancel** and **Save Bookmark** actions. The folder becomes a select over the folders that exist with a **No folder** entry — **Custom path…** hands the field back to the `/` syntax for spellings the list doesn't know. Parsed tags preview as `#` chips under the field, and the rating's targets are 44px. From `lg` up the dialog is unchanged.
- 1e2261a: On windows narrower than `lg`, the app now has a mobile manager shell. The header's top bar holds a menu button, the view on screen with its saved count, and **Add**; the menu button opens the navigation drawer, which holds the same smart views, saved views and folder tree as the wide-window sidebar. The drawer is a dialog: it takes focus, closes on Escape, the scrim or its close button, and returns focus to the menu button. The separate **Folders** toggle, the saved-view row above the list, and the **Add New**, **Digest** and **Help** buttons that used to sit in the header on narrower windows are gone, since the drawer carries all of them. Under 40rem every control is a 44px target and the list is a single column in every view mode.
- ee348a8: On windows narrower than `lg`, the manager has the mobile mockup's selection surfaces. The header's compact filter row holds the rating filter, a **Newest**/**Oldest** quick sort for the date ordering, and a **Select** toggle that turns taps into multi-select — no modifier keys needed on a touch screen. A multi-selection pins a bar to the bottom of the screen: **N selected**, **Clear**, and **Bulk Edit**, which opens the bulk edit controls. The list pays the bar's height as bottom padding, so the last bookmark is never under it. From `lg` up nothing changes: the filter bar keeps its rating and sort controls, and the bulk edit band appears as before.

### Patch Changes

- 798dac2: Messages raised in the background (link checks, archive lookups, imports, theme upload and undo) now follow the same locale-aware formatting as the rest of the interface, so counts of 1,000 and above are grouped, for example "Undo delete (1,200)". The wording is otherwise unchanged and the app still ships in English only.
- b347f99: Interface text now comes from a message catalogue, and counts of 1,000 and above are grouped for your locale (for example "2,089 bookmarks"). The app still ships in English only; this is the groundwork for choosing an interface language.

## 0.13.0

### Minor Changes

- f0e154b: The manager has the design system's navigation sidebar. From `lg` up, a persistent rail holds the brand and the help entry point, **Add Bookmark**, the smart views (**All Bookmarks**, **Weekly Digest**, **Never Opened**, **Untagged**, **Broken Links**) with a count on each and the one on screen marked `aria-current="page"`, the saved views, and the folder tree behind a **Manage folders** switch. **Untagged** is a new filter — also a toggle in the filter strip, and a saved view can hold it. Narrower viewports keep the header's Folders toggle and the saved-view row above the list.

## 0.12.0

### Minor Changes

- 5e6e5e9: The selection and bulk-edit bar speaks the unified design system. The bar wears the manager mockup's selection-context reading — a surface-container band under a hairline border with the count on tabular label type beside the check-box marker — the tag fields render the design system's input-field, the folder and rating pickers the tokenized native select, and the actions take the canonical button intents (Apply on primary, Delete on destructive, Clear selection on secondary). The bar's behavior is untouched: the inline confirmation (including the two-press guard above ten bookmarks) stays in the bar so the selection remains visible, and every control still keeps the selection alive while it is being edited.
- b4bddd9: The bookmark cards and list speak the unified design system. Cards render the card-interactive recipe — the resting hairline card with the hover raise, and the selected state on the 2px primary border with `aria-pressed` — with the favicon in the mockup's 36px roundel, the title on headline-sm, the URL on the mono `ui-url` line, tags as `ui-tag` chips and the rating as the mockup's filled-star-plus-count reading. The list's column engine is unchanged, rows space to the mockup's 16px gutter, and the virtualizer's scroller no longer forces left-to-right layout onto the filter strip and cards in right-to-left documents.
- 6b70b28: Migrate the manager header and toolbar chrome to the unified design system

  The manager's chrome region now speaks the design system's vocabulary (#250, first link of the sequential manager chain): the natural-language search is an `input-field-icon` — 40px, leading search icon, a provider-ready badge on the trailing slot and the shared spinner while the agent runs; header actions render the canonical intents (Add New on primary, the rest on the mockup's button-with-icon outlined reading with the screens' icons, Help/Options as tonal bordered icon buttons); the filter strip's text input is an input-field-icon with a trailing clear affordance, the rating/sort selects are the tokenized native element, the broken-only/never-opened toggles and tri-state tag chips wear the pressed-state recipe, and sort direction is a button-with-icon; the view selector is the mockup's segmented control with `aria-pressed`; saved-view chips and folder-tree rows carry the pressed-state and sidebar-row recipes. Filtering and sorting logic is untouched, and the header action strip keeps its full-width, scrollable #210 behavior.

- e2b1037: The empty shelf speaks the unified design system. The empty collection renders the manager mockup's centerpiece — the layered card-stack mark, the headline-scale title, body copy on the on-surface-variant tone, and the canonical button intents (Add New on primary with the add icon, Import on secondary with the upload icon) — and the filtered-to-empty readings (an agent action that matched nothing, or a search with no results) keep their compact column at headline scale with Clear search on secondary. Which state shows, and when, is unchanged.
- 1446fd9: The link-sweep bar speaks the unified design system. The status strip wears the manager band recipe — a surface-container fill under a hairline border — with the check sentence on body type, the counts as tonal `ui-tag` chips, the progress bar on the primary role over a surface-container-high track, and the canonical button intents (Stop and Show them on secondary; the ghost intent retires). Sweep behavior is untouched: the checks still run through the service worker with the public-HTTP boundary intact, and the finished sweep still hands off to the broken-only filter.

## 0.11.0

### Minor Changes

- 704512e: Migrate the change-review dialog to the unified design system

  ChangeReviewModal — the diff dialog every proposed change is reviewed through (AI organize, broken-link archive copies) — now renders the design system's modal-standard shell at the duplicate-review mockup's wide 2xl reading: a divided header carrying the explainer as the body-sm description, proposal rows as `ui-card` compositions whose tags render `ui-tag` chips (a gained tag wears the screens' tertiary reading), raw URL values pinned LTR in `ui-url`, and a footer with the live selection count beside the canonical intents — the bulk accept toggle and Cancel on secondary, Apply on primary. The review contract is unchanged: every row starts accepted, rows drop individually, and nothing writes until Apply.

- 16b8207: Migrate the weekly digest modal to the unified design system

  DigestModal now renders the design system's modal-standard shell with the
  weekly-digest mockup's divided header and tinted footer band: each digest
  section is a ui-Card with the mockup's headline-sm title and label-sm bookmark
  count, and items show the mockup's label-lg title over a mono-sm URL. Button
  intents follow the mockup's annotations — the model-powered "Triage untagged"
  action wears the tertiary AI-assist accent with its sparkles icon, "Show never
  opened" is secondary, and "Done" closes as the primary. Which bookmarks land in
  each section and the digest's generation are unchanged — presentation only.

### Patch Changes

- 700d450: Fix the help modal opening pushed below the viewport midline and clipped past its bottom edge. The dialog panel's max-height cap carried a cyclic percentage that grid track sizing cannot resolve, so the scrim's row sized to the panel's unclamped height; the cap is now viewport-definite and tall dialogs center correctly with their body scrolling internally.
- b167de0: Fix the options modal opening pushed into the lower half of the viewport and clipped past its bottom edge. The dialog panel's max-height cap carried a cyclic percentage that grid track sizing cannot resolve, so the scrim's row sized to the panel's unclamped height; the cap is now viewport-definite and tall dialogs center correctly with their body scrolling internally.

## 0.10.0

### Minor Changes

- 97c3f4a: The import/export panel renders through the unified design system: it is now the modal-standard dialog itself — the divided header carrying "Import & Export" with the mockup's description line, and the tinted footer band holding the tonal bordered Close. The format tabs, the dashed file drop zone, and the paste/preview fields are new ui-* screen recipes; export sections carry a live bookmark-count tag, the JSON download wears the filled primary recipe with the HTML download as its tonal secondary, and the append/replace confirmation sits on a card with the system's Cancel/Import footer pair. The JSON and Netscape HTML parse/export round-trip is unchanged.
- 527620f: Migrate the options modal to the unified design system

  OptionsModal (and its key-encryption section) now render the design system's modal-standard shell at the options-settings mockup's wide 2xl reading: headline-sm section headings with body-sm sublines, label-md rows, the active-provider status pill, and the native select and file controls tokenized as `ui-input`. The canonical button intents map the actions — primary exits, destructive clears the API key, tertiary drives the model-list refresh, secondary takes the discards. Provider model lists, key management and encryption flows are unchanged — presentation only.

- e647e45: Migrate the quick-add popup to the unified design system

  The MV3 quick-add popup renders the toolbar mockup's compact shell: the brand-mark header, labeled input fields (the URL field in Fira Code with a forced LTR reading), the folder/tags grid, and a divided footer pairing the tonal "Open BookmarkIt" with the crimson "Save Bookmark". The design-system CSS and self-hosted fonts now load in the popup entry, and popup.html carries a light `data-ui-theme` default so the themed frame paints before the theme bridge runs. The save flow, tab discovery and chrome.* integration are unchanged; Escape still closes the popup.

## 0.9.0

### Minor Changes

- c6aacbe: The edit-bookmark dialog moves onto the unified design system: the divided-header `ui-Modal` shell with a tinted footer band, 40px input fields with on-surface labels, the URL field's mono/success/error presentation with explicit status lines, and secondary/primary footer actions beside the violet AI Suggest buttons. Validation, LLM suggestions, the folder autocomplete and the keyboard contract are unchanged — only the presentation layer migrates (first surface of the #256 adoption plan).
- 4b77e49: Migrate the help/shortcuts modal to the unified design system

  HelpModal now renders the design system's modal-standard shell (divided header, tinted footer) at the help-shortcuts mockup's wide 2xl reading, with design-system typography, `ui-kbd` keycap chips for every real binding (including undo via Cmd/Ctrl+Z), example-command chips for agent search, and the mockup's shortcut-row recipe. The design-system Modal gains a `size` prop for the wider shell reading.

- 49c6c57: The delete-confirmation and message dialogs render through the unified design system's modal: a divided header carrying the title — the deletion question rides it as the dialog's accessible description — the banner in the body for messages, and the tinted footer band with the tonal bordered Cancel/Close. The destructive confirm wears the filled-danger recipe with its shadow. The keyboard contract — focus trap, Escape, focus restoration, and the guard that refuses to abandon a deletion in flight — is unchanged.

## 0.8.0

### Minor Changes

- 0f14740: The app entry loads the unified design system CSS once, and the theme hook stamps `data-ui-theme` on the document root (derived light/dark from the selected theme background) and maps the user accent onto the design system brand tokens. No surface renders the unified components yet — this is the plumbing every surface migration rides on.

## 0.7.2

### Patch Changes

- 0b58ff5: Patch the transitive dependency chains flagged by the open Dependabot alerts:
  an npm override pins `@grpc/grpc-js` to 1.14.5+ so the Firebase store's
  firestore transport no longer ships the vulnerable 1.9.16 (GHSA-m9gg-hp2v-232j,
  high — `getAuthContext` could return unauthorized certificates as authorized;
  GHSA-f596-whhp-79r4, low). `vitest` moves to 5.1.1, past the mock-registration
  code injection (GHSA-qxg6-89mg-rqv8) and its Windows traversal bypass
  (GHSA-xp26-3454-mjgp). An override moves the Storybook docgen chain's `glob` to
  14.0.2 (GHSA-3g3m-2fjr-6pw4), which also lifts that chain's nested `minimatch`
  to 11.0.1 (GHSA-g3hv-75wg-m249). `npm audit` is clean.
- 842b1db: Correct the store-facing branding: the Chrome Web Store display name (the
  manifest `name`) now reads "BookmarkIt by True Line AI LLC" instead of
  "BookmarkIt by True-Line AI LLC".

## 0.7.1

### Patch Changes

- 48975d5: Ghost buttons (the quiet, text-style ones — "Clear Search" in the header action strip, "Clear search" in the empty states, "Clear filters" in the filter bar, and their siblings) now show an underline whenever they are enabled, so they read as clickable at rest instead of blending in with plain secondary text. Disabled ghost buttons keep the plain look, and hover behavior is unchanged.
- 3e1bce3: Options no longer shows a 403 when opened before an API key exists.

  Endpoint-driven discovery (#225) made the model list load on open fire a real request. For a hosted provider with no key yet, that request could only come back refused — Gemini answers 403 — so entering Options read as an error before anything was configured. The picker now waits for a key on hosted providers and lists keylessly as before on local servers; the typed-id field and its guidance stay available in the meantime.

- 92d2cd5: Stop holding the natural-language search box shut while the semantic widening
  runs: the list already shows the plain search the moment the plan lands, and the
  vector-index pass now widens those results in the background instead of keeping
  the box disabled and searching for as long as a cold or stale index takes to
  embed (previously 15–20s after, for example, organizing or de-duplicating had
  changed many bookmarks). Concurrent searches share one rebuild: a query that
  arrives while the index is being rebuilt waits for that rebuild to commit and
  then re-checks what is still missing, so the collection is never embedded
  twice and a refresh can never commit out of order.

## 0.7.0

### Minor Changes

- 9afe400: Run the natural-query agent engine on the Vercel AI SDK, and load model lists only from the endpoint.

  The hand-rolled LLM layer (five per-provider fetch adapters, a JSON-reconstruction parser, and a retry wrapper) is replaced by the AI SDK's provider abstraction with schema-enforced plan output. Plans are still normalized against the same per-action whitelist before anything applies them, and plans still execute through the ordered pipeline unchanged.

  Model pickers now show only what the configured endpoint actually serves: no provider ships default model names or canned fallback lists, so nothing displayed can silently rot. A provider without a chosen model explains itself in the app instead of failing on a request. Users who had a model selected keep it; everyone else picks one from the freshly loaded list (or types an id) the first time they open Options.

  The AI SDK ships in its own load-on-demand chunk: startup cost is unchanged, and the vendor code is fetched once, locally, on the first generation call.

## 0.6.2

### Patch Changes

- 3723965: Make the gated natural-query search read as disabled: the no-provider state now
  darkens the input's fill and border instead of only swapping to the near-identical
  muted surface, so it is clearly distinguishable from the editable state.

## 0.6.1

### Patch Changes

- 9056f33: Add a Clear button next to the stored API key in Options — for remote providers and the optional local-provider key — so a key can be removed without retyping the field.

## 0.6.0

### Minor Changes

- 702b8db: Add an optional API key for the Ollama and LM Studio providers. Neither needs one when run locally; a key set in Options is sent as a Bearer token, for servers behind an authenticating proxy.
- 3386315: Browser agents can now read your bookmarks — if you say so. A new, off-by-default "Agent access" option in Options turns on two read-only WebMCP tools (`search_bookmarks` and `list_folders`) offered by the full app tab to AI agents running in the browser, for as long as that tab stays open. Agents can search the collection (title, URL, description, tags, with folder/rating filters) and list its folders, but never change, add, or fetch anything; results are capped and report how much was truncated. Requires a browser with WebMCP enabled — where it is not available, the option says so instead of toggling.

## 0.5.1

### Patch Changes

- d1214b2: The header toolbar reads correctly again: the action strip (Add New, Folders, Import/Export, Remove Duplicates, Digest, Check Links, and the view selector) no longer clips its last buttons at the window edge — the header rows run full width, so the strip fits on desktop and only scrolls horizontally when the window is genuinely too narrow — and the provider-gated search box, which is disabled until a provider is configured, now actually looks disabled (muted background and text) instead of an opacity fade that vanished against the header.

## 0.5.0

### Minor Changes

- 753d34b: The bookmark list gains a view selector in the header: **Single column** (one full-width card per row), **Flow columns** (the current responsive shelf, still the default), or **Grid** (the same cards in a denser responsive grid of up to eight columns). The choice persists per browser.

### Patch Changes

- 49b7c3c: Delete the selected bookmarks with Cmd/Ctrl+Delete in addition to D and Cmd/Ctrl+D.
- db3a950: The natural-language search box is disabled — and visibly so, with a placeholder pointing at Options — until an LLM provider is actually configured: a key set for Gemini, OpenAI, or Grok, or a local Ollama or LM Studio chosen. The same readiness rule the duplicate second-opinion and semantic search already apply now gates the box, so it can no longer send a doomed request and answer with an error before falling back.
- 7993049: Local LLM providers (Ollama, LM Studio) no longer get the "API key is missing" error when a natural-language search or organize run fails. Those providers have no API key field and need no key: an HTTP 401/403 from them is now reported as the server refusing the request (pointing at `OLLAMA_ORIGINS` or LM Studio's CORS setting), and an unreachable local server is reported as such instead of an internet-connection problem. An organize run stops at the first slice a local server refuses or cannot serve, showing that guidance, instead of silently working through every remaining slice. Hosted providers' messages are unchanged.

## 0.4.0

### Minor Changes

- 3066fbe: The bookmark list now flows into responsive columns: it measures its own width and shows as many equal-width columns of cards as fit, one on small screens up to five on the largest, reflowing as the window or the folder pane changes. The content area widens past its old reading-measure cap to give the columns room, centering at a 2720px ceiling on the very largest screens.

## 0.3.4

### Patch Changes

- f118061: Activation gestures now act on the selected bookmark: a second click, Enter, Space, or double-click opens it in a new tab, while Shift+Click and Shift+Enter open the editing modal. Enter previously only re-selected and double-click opened the editor.

## 0.3.3

### Patch Changes

- 2cf8f53: Use the chosen extension artwork (icon128.png) as the web favicon instead of the placeholder bookmark, and drop the favicon.svg placeholder.
- 40c7666: Narrow the extension's host permissions from `<all_urls>` to `http://*/*` and `https://*/*`, exactly the two schemes URL checks can ever target. Behavior is unchanged: the same install-time warning applies, and the public-HTTP(S) fetch boundary in the service worker is untouched.

## 0.3.2

### Patch Changes

- 3c2b9e1: Replace the Vite scaffolding favicon with the BookmarkIt brand mark (bookmark red on warm paper), point index.html at it, and stop shipping vite.svg in the package.
- 3c2b9e1: Replace the dev-facing manifest description with the store description ("Save, organize, search, filter, and sort your bookmarks in one place."), matching the single-purpose statement filed on the Chrome Web Store privacy form.

## 0.3.1

### Patch Changes

- 0c5ee1f: Rename the extension to **BookmarkIt**. The Chrome Web Store display name (the manifest `name`) becomes "BookmarkIt by True-Line AI LLC" with `BookmarkIt` as the `short_name`; page titles, the quick-add error state, the context-menu item, and omnibox suggestions use the new name, and the shipped third-party notices header follows it. Technical identifiers are unchanged, including the bookmarks root folder title.

## 0.3.0

### Minor Changes

- 97d1d52: A visual refresh of the app, plus optional 3D effects.

  - The header no longer crops the search bar or overlaps the list: its height is
    measured from its content at every width, and the action row wraps with
    proper spacing.
  - New default palette: warm paper surfaces, ink text, and the brand mark's
    bookmark red as the accent. Custom themes keep working; URL text now uses a
    muted mono style that meets WCAG AA contrast.
  - Bookmark cards gain a subtle resting shadow, a hover lift, and a two-line
    description clamp; the filter bar takes less vertical space; the options
    button is a proper gear icon.
  - New decorative 3D effects, on by default and toggleable in Options →
    Appearance: a dimensional bookmark-ribbon brand mark in the header that
    settles and tilts toward the pointer, and a small card stack that assembles
    on an empty shelf. Both render locally, stay entirely out of the initial
    bundle and the popup, render a single static frame under
    prefers-reduced-motion, pause when hidden or offscreen, and fall back to the
    static marks when WebGL is unavailable.

### Patch Changes

- b82ca62: Mobile layout cleanup (#151): at phone widths the header consumed 262px of a
  667px screen and the filter bar another 326px.

  - The header's action row is now one horizontally scrollable strip instead of
    wrapping into four or five stacked rows; it stays centered when it fits.
  - The keyboard hint line is hidden below 40rem — there is no keyboard to hint
    at on a touch device.
  - The filter bar's text filter takes a full-width row below 40rem and the
    discrete controls (rating, broken-only, never-opened, sort, direction)
    scroll horizontally as one strip instead of wrapping across six lines; the
    tag chips keep wrapping.
  - The folder pane overlays the content area as a full-width sheet below 40rem
    instead of taking 60% of the viewport and crushing the bookmark list.

## 0.2.1

### Patch Changes

- f7858f1: The extension toolbar and chrome://extensions listing now show the bookmarkit
  emblem instead of the placeholder icons. The same assets are registered at the
  manifest top level so packaging and the extensions page pick them up.

## 0.2.0

### Minor Changes

- 776b91e: Recover a dead link from an archived copy.

  Once a sweep has found dead links, **Find Archived Copies** asks the Internet
  Archive whether it kept a copy of each one and shows what it found as a diff. It
  proposes: nothing is re-pointed until you accept it, and accepting is one undo
  however many links changed.

  It asks about the dead links you have selected, or the ones on screen when nothing
  is selected — so a folder, a search or a selection is how you scope it. Only public
  http(s) addresses are asked about, the request goes to one hard-coded host with the
  bookmark's URL as a parameter, and the snapshot address that comes back is
  validated as a public https address on the archive's own host before it can reach a
  bookmark. Recovered bookmarks are marked for re-checking rather than assumed good.

- 5a84f35: Multi-selection can now do more than delete. Selecting several bookmarks brings
  up a bar that adds or removes tags, moves them into a folder, and sets or clears
  ratings across the whole selection.

  Tags are added and removed rather than replaced, so bulk-tagging forty bookmarks
  does not discard forty sets of existing tags. Bookmarks the change would not
  alter are left untouched instead of being rewritten with a new modified date, and
  the bar says how many those are before you apply. A large selection asks for
  confirmation once, and the whole batch is a single undo.

- 70aa3f7: Find the bookmarks that no longer resolve. "Check Links" sweeps the collection a
  few links at a time, marking whatever it cannot reach, and remembers what it
  checked so stopping or closing the app resumes rather than restarts. The results
  are a filter: "Broken only" in the filter bar, or asking the agent for your
  broken links. Only public http(s) addresses are checked, bookmarks marked "Ignore
  checking" are skipped, and no bookmark is ever re-pointed at a redirect on its
  own.
- 5ce9d06: Reach Bookmarkit without opening it. Type `bm` and a query in the address bar to search what you have
  saved and jump straight to it — matched locally, so there is no wait. Right-click a page to bookmark
  it, or right-click a link to bookmark the link rather than the page it sits on, which was not possible
  from the popup at all. And `Alt+Shift+B` opens quick add for the current page; rebind it at
  `chrome://extensions/shortcuts`.
- d730dc9: Stop sending your bookmark domains to Google by default. Every bookmark without its own icon used
  to request one from google.com on render, so opening the list reported the collection to a third
  party. Icons now come from the bookmark, then the browser's own favicon cache, then a local
  placeholder; the remote service is opt-in under Options → Privacy.
- 9a1aac3: Folders are somewhere to stand rather than a text field. A "Folders" pane shows the
  tree your `folderId` paths already imply, with per-folder counts; clicking a folder
  filters to it and its subfolders, combines with the other filters, and can be saved
  as a view.

  Rearranging is direct: drag bookmarks onto a folder to move them (a dragged card
  takes the whole selection with it), drag a folder onto another to renest it, rename
  one in place, or remove one — which moves its contents up to the parent and never
  deletes a bookmark. Each gesture is a single bulk write, so it is also a single
  undo. The form's folder field now completes against the folders you have, so a typo
  is a typo instead of a new folder.

- 08e1166: "Clean up my bookmarks" asks your LLM for tags, folders, and missing descriptions
  across the bookmarks in view, and shows the result as a diff: one row per
  bookmark, every row ticked, unticking anything you disagree with. Nothing is
  written until you apply, and applying counts as a single change, so one
  Cmd/Ctrl+Z puts the whole tidy-up back.

  Titles and URLs are never proposed, existing tags and descriptions are added to
  rather than replaced, and a suggested folder is matched against the folders
  already in use instead of becoming a second one beside them. Large collections are
  asked about in slices with progress and a Stop button.

- 4425a6a: Suggestions now read the page instead of guessing from its URL. In the extension,
  the background worker fetches the page — public http(s) only, no redirects
  followed, HTML only, capped, and with cookies omitted — and its own title,
  description and opening text go to the model inside the usual untrusted-data
  containment. An empty title is filled in from the page; one you wrote is left
  alone. The web build keeps working from the URL as before.
- 8f5c9a8: Searches and filters can now be saved. Once the list is narrowed down, "Save
  current view" names what is on screen — the agent's plan, the manual filters, or
  both — and it comes back as a chip above the list. The chip for the view you are
  currently looking at is highlighted, and stops being highlighted as soon as you
  change something.

  Saved views are read back as untrusted data: a stored plan goes through the same
  action whitelist an AI response does, so a view that was hand-edited or written by
  a newer version cannot introduce an action this version does not know.

- 4793ade: "Remove Duplicates" can now spot the same article saved under two different URLs.
  After the rule-based pass, a configured LLM is asked about the pairs no rule can
  settle — a canonical link and a syndicated copy, a paginated page and its print
  view — and its proposals appear in the usual confirmation dialog with the reason
  for each pair shown. With no provider configured, or a key still locked, nothing
  changes: the deterministic pass is the default and remains the whole of it.
- 4d8ae8e: Search now understands meaning as well as spelling. With a provider that offers
  embeddings (Gemini, OpenAI, Ollama, LM Studio), "that article about vector
  databases" finds the bookmark titled "Pinecone basics". Exact matches stay at the
  top and nothing is taken away, so a search never gets worse.

  Each bookmark is embedded once and cached locally under a fingerprint of its text,
  so only edited bookmarks are re-embedded and matching stays local. That also mends
  the old fallback cliff: when the agent request fails, the natural-language query
  still finds things instead of degrading into a substring search for the whole
  sentence.

- ebc7309: Detect duplicates by the page a bookmark points at instead of its exact title and URL, so `http`
  versus `https`, `www.`, trailing slashes, tracking parameters, and a renamed copy all match. When
  copies differ, the one carrying tags, a rating, or a description is kept — including when both
  copies arrive in the same import.
- 592a75e: Undo now covers every change, not just deleting and sorting. Edits, adds,
  imports, de-duplication, and "replace all" can all be taken back, and Cmd/Ctrl+Z
  walks back through the last ten changes even after their toasts have gone.

  Undo is derived from the write itself rather than snapshotted at the call site,
  so a restored delete or overwrite brings back tags, ratings, folders, and notes
  along with the bookmarks. Destructive changes keep their offer until it is used
  or dismissed instead of expiring on a timer.

- 0432fc9: Report the week: a digest of what you saved, what you never opened, and what you
  left untagged.

  Opening a bookmark now records when, which is the only thing Bookmarkit observes
  about a bookmark rather than being told. That makes two new ways to find what a
  large collection has buried: a **Never opened** filter and a **Last opened** sort,
  both of which the agent can ask for and a saved view can hold.

  **Digest** in the header collects the three lists and offers the obvious next
  moves — filter to what you never opened, or hand the untagged ones to the
  organizer for tag suggestions. Naming the themes among the week's additions is the
  only part a provider does; without one, additions are grouped by the folder or tag
  they already carry.

### Patch Changes

- 0a470d6: Stop the UI from freezing when importing or reordering a large collection. Chrome reports one event
  per bookmark it touches, and each one rebuilt the whole list, so importing N bookmarks did N full
  rescans. A write now refreshes the list once, however many bookmarks it covers.
- 38889f2: Keep imported folders in the real bookmark tree, and stop a failed replace from taking your
  collection with it. Bulk imports put every bookmark flat under the `bookmarkit` root, so folders
  showed up in Bookmarkit but `chrome://bookmarks` and every synced device saw one pile. Replacing all
  bookmarks also deleted the old ones before writing the new ones; now the replacements are written
  first and a failure part way through leaves the collection untouched — including the folders, so a
  replace no longer leaves empty shells of the folders it replaced, and a failed one leaves no new
  folders behind.
- b73b3c1: Internal restructuring of the full app with no change in behaviour: the LLM provider settings and
  their passphrase lock, the agent request lifecycle, bookmark selection, and the undo offer each moved
  out of the one large component into their own hook. They are now covered by tests, which the rules
  inside them — the API key never reaching synced storage, a failed encryption write keeping the key, a
  superseded agent reply being discarded — previously were not.
- b15b924: Every dialog now closes with Escape and keeps focus inside it. Only three of them did: the bookmark
  form, Options, and Import/Export had no keyboard way out at all, and Tab could wander off into the
  page behind them. The three that worked each listened on the document, so Escape also reached the
  list behind the dialog — clearing your selection as it closed — and the Theme File Format dialog took
  Options with it when dismissed. Escape now belongs to whichever dialog holds focus, and focus returns
  to whatever opened it. App shortcuts no longer fire behind an open dialog, and `h` no longer toggles
  the header while you are reading one.
- 3a2ed46: Harden LLM response and error handling: a programming bug no longer reports itself as "could not
  reach the LLM provider", plans wrapped in prose or in a second code fence are read instead of
  silently coming back empty, a rate-limited provider asking for an hour surfaces the limit instead of
  stalling the request, and following a URL redirect can no longer bounce between two URLs.
- 860b891: Stop Firebase mode from looking like your bookmarks disappeared. A dropped or refused connection
  replaced the list with an empty one, so every bookmark vanished from the screen and a save from that
  view would have been made against nothing. The last loaded list now stays put and the problem is
  reported instead. A refused sign-in also used to leave the app loading forever; it now says what
  went wrong, and a collection that could not be opened says so rather than showing an empty list you
  could add to.
- 0a210a0: Keep folder structure, tags, and rating through an HTML export and re-import. HTML export wrote one
  flat list, so backing up to HTML and restoring it collapsed every bookmark into a single folder.
- d32d169: Let you retry a failed import, and stop a hand-edited file from writing junk into your collection.
  Picking the same file twice in a row did nothing, because the browser only reports a change when the
  selection changes, so a rejected file could not be corrected and re-picked. A JSON import is now also
  checked before you confirm it: the count you approve is the number of bookmarks that will actually be
  added, entries without an openable http(s) address are named as skipped instead of silently dropped,
  and fields like a rating of "4" or tags written as one comma-separated string are normalised at the
  boundary rather than breaking the list later.
- cea435a: Saving a sort order now reaches bookmarks inside folders. Only root-level bookmarks were actually
  moved, so a foldered collection kept its old order with no notice, even though the view showed it
  sorted. The order is applied within each folder, and folders stay where you put them.
- 8fb0d46: Make the star rating behave like a real radio group: one tab stop instead of five, arrow keys to
  change the rating, and ArrowLeft off the first star to clear it back to unrated.
- e2d6250: Release bookmark-store listeners on teardown, so remounting no longer accumulates Chrome bookmark
  event listeners or Firestore snapshot subscriptions that keep firing into a discarded store.
- 20b0c6e: Stop a bookmark refresh from running after the page that asked for it has gone. Changes made
  elsewhere are gathered up for a moment before the list is reread, and closing the popup in that
  moment left the reread scheduled against a browser API that was no longer there.
- 1ecabc8: Fail fast when an LLM request hits its timeout. A hung provider now surfaces after the 30s deadline
  instead of silently retrying twice more and leaving the search spinner live for over a minute.

## 0.1.1

### Patch Changes

- 24b2adb: Restyle the web app and Chrome popup with the Bookmarkit Design System.

## 0.1.0

### Minor Changes

- 9d67f77: Add a deterministic filter bar (tag chips, rating, sort, instant text filter) that works with no
  LLM configured, and a toolbar quick-add popup that bookmarks the current tab and edits an
  already-saved URL instead of duplicating it.

### Patch Changes

- f0fbb5e: Ship the MIT license and generated third-party notices in extension release archives.
- 9d67f77: Publish the packaged extension to GitHub Releases so installing no longer requires cloning and
  building. Every CI run also attaches the same zip as a downloadable artifact.
