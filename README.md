# BookmarkIt

**BookmarkIt** is a React bookmark manager with a **Chrome MV3 extension**
and a standalone web edition. The extension can also search and organize bookmarks
with a configured AI provider.

Key capabilities include:

- Natural-language search and AI-driven actions
- Multi-provider LLM integration (Gemini, OpenAI, Grok, Ollama, LM Studio)
- Import/export to JSON, Netscape HTML, or Markdown link lists
- Chrome bookmarks as the primary store with optional Firebase Cloud Sync across devices

The project is built with Vite, styled with Tailwind CSS, and designed for flexibility through runtime configuration and modular architecture.

---

## Features

- Saved views
  - Name what is on screen — an agent plan, manual filters, or both — and return
    to it from a chip
- Folder tree
  - Browse, filter, and rearrange folders; drag bookmarks into one, drag a folder
    into another, rename or remove one without losing what it held
- Navigation sidebar (on wide windows, `lg` and up; a slide-over drawer opened
  from the top bar's menu button on narrower windows)
  - Smart views with a count on each — **All Bookmarks**, **Weekly Digest**,
    **Never Opened**, **Untagged**, **Broken Links** — beside the saved views and
    the folder tree. Choosing a view shows the whole collection that way and
    leaves any folder; the filter strip's toggles can still combine the two.
    **Broken Links** is a page of its own: the Link Health & Archive Recovery
    view (below) — the workspace view on wide windows, the full-page sheet on
    narrow ones
  - A maintenance footer with **Check Links**, **Remove Duplicates**,
    **Import / Export** and **Options** — the same actions and dialogs as the
    header's buttons on wide windows, in the rail and in the drawer alike.
    On narrow windows the drawer is these actions' only home: the header's
    strip keeps just the view selector (until the phone widths, where it
    leaves too) and the contextual clear-search
  - A collapse toggle that folds the rail to a 64px mini rail — icon rows that
    name themselves on hover, the folder tree and the maintenance footer among
    them — folding the workspace, header and toast dock inward with it. The
    fold persists across sessions and expanding restores the full rail; the
    drawer on narrower windows never collapses
- Semantic search
  - Finds “that article about vector databases” even when none of those words are
    in the bookmark, and keeps the exact matches at the top
- Natural language commands (AI agent)
  - Press **Cmd/Ctrl+K** to summon the agent command bar — a Spotlight-style
    overlay, not a field in the filter strip
  - Examples: “find github”, “show all music, concert, or instrument bookmarks”, “find tags: react then sort by rating descending”, “show 3 stars or more”, “remove duplicates”, “clean up my bookmarks”
  - Agent progress renders inline inside a scrollable banner with live step notes, per-step match counts, completion toasts, and per-run/session token usage totals.
  - Persist sorted order across all bookmarks (e.g., “reorder descending by title”). A saved order
    is applied within each folder, since a bookmark’s position only exists among its siblings.
- Import / Export
  - JSON array of bookmarks
  - Netscape Bookmark HTML (compatible with browsers’ export files)
  - Markdown link list (`- [Title](url)` bullets)
  - “Skip URLs already in library” on the import confirmation, with the count
    you approve reflecting the choice
  - On narrow windows (below `lg`) Import & Export is a full-page sheet —
    back to bookmarks over the same tabs
  - Bookmark management
  - Add, edit, delete, tag, folder, rating, favicon support. On narrow windows
    (below `lg`) the form is a full-page sheet — back to bookmarks, the folder
    under the title, **Cancel**/**Save Bookmark** pinned to the bottom — with
    the folder picked from a list (**Custom path…** keeps the `/` syntax for
    spellings the list doesn't know). Wider, it stays the centered dialog.
  - List views, chosen with the header selector and remembered per browser:
    **Single column** (one full-width card per row), **Flow columns** (the
    default responsive shelf: the list flows into equal-width columns that fit
    its width — one on small screens, up to five on the largest — reflowing as
    the window or the folder pane changes), or **Grid** (the same cards denser,
    up to eight columns)
  - Multi‑select (Cmd/Ctrl+Click, or **Select** in the header's filter row on
    narrow windows), open in new tab (click the selected bookmark,
    double‑click, or Enter)
  - Every bookmark card carries its own **Edit** pencil named after the
    bookmark. On narrow windows the card also shows where the bookmark lives
    — its folder, `#` tags, and **Unrated** when nothing is set
  - Detect and review duplicates pair by pair — both copies side by side,
    with where the match came from (rule or LLM) — and remove only the pairs
    you confirm; the LLM's second opinion covers the same article saved under
    two URLs
  - Bulk edit a multi-selection: add or remove tags, move to a folder, set or
    clear ratings, and **Auto-Tag** the selection with your LLM (one
    suggestion, landed in the Add-tags field and reviewed before applying) —
    one write, one undo. On narrow windows the selection sits in a bar pinned
    to the bottom of the screen (**N selected**, **Clear**, **Bulk Edit**),
    and **Bulk Edit** opens a full-page sheet — the selection's preview, the
    same fields, and a Danger Zone
  - Undo the last ten changes with Cmd/Ctrl+Z — edits, adds, deletes, imports,
    de‑duplication, sorts, and “replace all”
- URL status
  - Lightweight validity check via HEAD request from the extension service worker
  - One‑click “Ignore checking” toggle per bookmark
  - Sweep the whole collection for dead links, resumable, and filter to what it
    found
- Suggestions that read the page, not just its URL
  - The extension fetches the page in its service worker and feeds its own title,
    description, and opening text to the model
- LLM integration (runtime‑configurable)
  - Gemini, OpenAI (ChatGPT), Grok (x.ai), Ollama (local), LM Studio (local)
  - Model discovery (where supported), custom base URLs, stored per provider
- Appearance
  - Options stages your changes until you choose **Done** — **Reset** puts
    things back the way Options found them, and closing or backing out
    discards the staged edits. Clearing a stored API key, encrypting it, and
    theme uploads still apply immediately. On narrow windows (below `lg`)
    Options is a full-page sheet with **Reset**/**Done** pinned to the bottom
  - A warm "bookmark shelf" look: paper-tinted surfaces, ink text, and the
    brand mark's red as the accent; custom themes keep working
  - Themes (Options → Appearance): **System default** follows your system's
    light or dark appearance live, with built-in **Light (Alabaster)**,
    **Dark (Slate)** and **High Contrast** palettes alongside your uploads
  - **Reduce motion**: Options → Appearance. Forces the transition collapse
    your system's reduced-motion setting provides — even when the system
    doesn't ask for it
  - Legal footers: the Help dialog and Options → About, Privacy & Licensing
    carry the version, the license, and links to this README's
    [privacy section](#privacy-and-storage) and the generated third-party
    notices
  - Interface language: Options → Appearance. "System default" follows the
    browser's language; the interface ships English today, applies with
    Options' **Done**, and the layout mirrors itself for right-to-left locales
    as their translations land
  - Optional 3D effects — a dimensional brand mark (in the header, or in the
    navigation sidebar on wide windows) and an
    animated card stack on an empty shelf — on by default in
    Options → Appearance. They render locally, respect reduced-motion
    settings, and fall back to static marks when WebGL is unavailable
- Storage
  - Chrome bookmarks (`localCompositeStore`) as the sole primary store
  - Optional Firebase Cloud Sync overlay across devices
- Keyboard shortcuts
  - Cmd/Ctrl+K summons the AI agent command bar; without a configured provider
    the shortcut answers with a notice instead of a field
  - Click selects; clicking the selected bookmark or double‑clicking opens it in
    a new tab
  - Cmd/Ctrl+Click multi‑selects
  - Enter or Space selects the focused bookmark, and opens it once selected
  - Shift+Click or Shift+Enter edits (E also edits the selected bookmark)
  - Esc clears selection
  - Cmd/Ctrl+A select all, Cmd/Ctrl+D delete selected
  - D deletes (with confirmation)

## Demo (quick tour)

- AI agent bar: press **Cmd/Ctrl+K** anywhere and type a natural-language query. With a provider
  configured the bar opens with the input focused; without one, the shortcut shows a notice pointing
  at Options instead.
- Options: button in the header on wide windows, the drawer's maintenance
  footer on narrow ones. Typing “options” in the agent bar works too.
- Import / Export: button in the header on wide windows (the drawer's footer
  on narrow ones) for JSON/HTML/Markdown.
- Remove Duplicates: button in the header on wide windows (the drawer's
  footer on narrow ones) or type “remove duplicates”.

## Getting started

### Prerequisites

- Node.js — version pinned in `.nvmrc` (`nvm use`)
- npm
- Google Chrome (for the extension)
- Optional:
  - API keys for LLMs (Gemini/OpenAI/Grok), or
  - Local LLM runtime (Ollama or LM Studio)

### Install a release (recommended — no build required)

1. Download `bookmarkit-v<version>.zip` from the **[latest release](https://github.com/qwts/bookmarkit/releases/latest)**.
2. Optionally verify it against the published checksum:
   ```bash
   shasum -a 256 -c bookmarkit-v<version>.zip.sha256
   ```
3. Unzip it.
4. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the
   unzipped folder.
5. Pin the toolbar icon. Clicking it opens quick-add for the current tab; "Open BookmarkIt" in the
   popup opens the full bookmark manager.

Want a build of an unreleased branch? Every CI run attaches the same zip as a `bookmarkit-extension`
artifact — open the run from the
[Actions tab](https://github.com/qwts/bookmarkit/actions/workflows/ci.yml) and download it from the
run summary.

### Build from source

Node is pinned in `.nvmrc` (`nvm use` picks it up).

```bash
git clone https://github.com/qwts/bookmarkit.git
cd bookmarkit
npm install
npm run build:chrome   # -> dist/, load that folder as unpacked
```

> **`npm run dev` is not a dev server.** It runs `vite build --mode development` — a sourcemapped,
> unminified build into `dist/`. There is no HMR: re-run it after each change and reload the
> extension from `chrome://extensions`. BookmarkIt requires Chrome's `chrome.bookmarks` API, so
> opening `dist/` outside the extension (for example via `npm run preview`) shows the install
> prompt screen rather than managing bookmarks.

### Standalone web edition

Use the pinned Node version and run:

```bash
npm ci
npm run build:web
npm run preview:web
```

The build produces a static website in `out/`. Open the URL printed by
`preview:web`. The web edition needs no extension, account, or API key.

- Choose **Add First Bookmark** and paste an HTTP or HTTPS URL. The site uses
  the URL as the title if you leave the title blank.
- Choose **Import Bookmarks** and use **Import HTML** for a file exported from
  your browser. Use **Import JSON** for a BookmarkIt export to keep folder
  paths, tags, and ratings.
- To back up the library, open **Import / Export**, choose **Export**, and
  download JSON. Bookmarks are stored in this browser profile for this site.
  Clearing site data removes the library, and a different browser, profile,
  or site address needs its own import.

The web edition supports search, folders, editing, and undo. Chrome's toolbar
capture, automatic link checks, AI features, and Firebase sync are available
in the extension.

## Chrome extension

Load either the released zip or your own `dist/` build (see **Install** above) via
`chrome://extensions` -> Developer mode -> Load unpacked.

The extension ships two surfaces from one build:

| Surface       | Entry        | What it is                                                                                                                                  |
| ------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Toolbar popup | `popup.html` | Quick-add for the current tab: prefilled title/URL, tags, rating, folder. Detects an already-saved URL and edits it instead of duplicating. |
| Full app      | `index.html` | The complete manager (search, agent, import/export, options). Opened from the popup's "Open BookmarkIt".                                    |

### Getting there without opening it

- **Address bar.** Type `bm` then a space, then anything: every word has to appear in a saved
  bookmark's title or address, so typing more narrows the list. Enter opens the highlighted match, or
  the best match if you never picked one. Matching happens locally against what you have saved — no
  network call and no model, because an address bar that waits feels broken. Tags and ratings live in
  BookmarkIt's own metadata rather than Chrome's tree, so they are not searched here; use the full
  app's search for those.
- **Right-click.** "Bookmark with BookmarkIt" on a page saves the page. On a link it saves the
  **link**, with the link text as the title — quick-add opens in its own small window because a link
  is not the tab you are on.
- **Keyboard.** `Alt+Shift+B` opens quick-add for the current page. Chrome reserves `Ctrl+Shift+B` /
  `⌘+Shift+B` for its own bookmarks bar and silently drops an extension that asks for them, which is
  why the default is `Alt`. Rebind it at `chrome://extensions/shortcuts`.

Permissions requested (`public/manifest.json`):

- `bookmarks` — the default store keeps title/URL in the real Chrome bookmark tree.
- `storage` — settings, themes, and the per-bookmark metadata layer.
- `contextMenus` — the right-click entry point above.
- `scripting` — on a link's "Bookmark with BookmarkIt" click, the worker reads the clicked frame once
  for the anchor pointing at the link's address, to title the bookmark with the link's own text
  (#365). This is the only code BookmarkIt runs in a page, it runs only at that menu click, and
  nothing is injected on load or left behind.
- `favicon` — serves bookmark icons from Chrome's own favicon cache, which never leaves the browser.
- `http://*/*` and `https://*/*` — lets the background service worker run URL reachability checks from
  a privileged context (bypassing page CORS), and lets the popup read the active tab's title/URL. The
  manifest asks for no scheme beyond the two the app bookmarks. Check requests are restricted to
  public http(s) hosts; private, loopback, and link-local addresses are blocked, and redirects are not
  followed.

## Configure AI providers

You can configure everything at runtime in the Options dialog (the header
button on wide windows, the drawer's footer on narrow ones; once a provider is
set up, typing “options” in the agent bar opens it too). Settings persist per browser in
localStorage. Until a remote provider has a key — or you pick a local one — the Cmd/Ctrl+K shortcut
answers with a notice rather than opening the agent bar, so the gate is met at press time.

Supported providers:

- Gemini
- OpenAI (ChatGPT)
- Grok (x.ai)
- Ollama (local)
- LM Studio (local)

Options per provider:

- API key (required for remote providers; optional for Ollama/LM Studio — set it only when the
  server sits behind an authenticating proxy) — a stored key can be removed with the Clear button
  next to the field
- Base URL (OpenAI/Grok optional; Ollama/LM Studio required, e.g., http://localhost:11434 or http://localhost:1234)
- Model: auto‑discovery where supported, or type manually

Local providers:

- Ollama: install and run, pull a model (e.g., llama3.1), set base URL: http://localhost:11434
- LM Studio: run the local server, set base URL (default is often http://localhost:1234)

Local providers need no API key. If your Ollama or LM Studio server sits behind an authenticating
proxy, set a key in Options and the app sends it as a Bearer token. Ollama only accepts requests
from origins it trusts: if it answers with an error (HTTP 403), set `OLLAMA_ORIGINS` to include
this app's origin (for the extension, e.g. `chrome-extension://*`) and restart Ollama. In LM
Studio, enable the server's CORS option. Errors from these providers point at the server rather
than at a missing API key.

Tip: If an LLM call fails or returns invalid output, the app gracefully falls back to a general search.

### Built-in Agents & WebMCP Access

In **Options → Built-in & Custom Agents**, you can choose the default Spotlight agent (`Assistant`,
`Librarian`, `Link Doctor`, `Researcher`, or custom profiles), customize model routing, pick allowed
toolsets or per-tool overrides, set write approval policies (`Read-Only`, `Review Changes First`, or
`Apply Directly with Undo`), cap max steps (`1–12`), and add plain-text custom instructions. Built-in
`Researcher` always stays read-only, and API keys/endpoints remain exclusively in **Provider & model**.

In **Options → Agent access**, **WebMCP browser agent access** is off by default and starts with
strictly read-only `Collection Read` tools when turned on. Use **Configure WebMCP Tools…** to adjust
toolsets, per-tool overrides, and write guardrails, or inspect live registered tools on the active tab.

## Optional: Build‑time defaults

You can set global defaults with Vite’s define. This is optional; the in‑app Options are usually enough.

vite.config.(js|ts) example:

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// You can also read from process.env or .env files (VITE_* vars)
export default defineConfig({
  plugins: [react()],
  define: {
    __llm_provider__: JSON.stringify("gemini"),
    __llm_options__: JSON.stringify({
      // apiKey: process.env.VITE_GEMINI_API_KEY,
      // model: 'gemini-2.0-flash'
    }),
  },
});
```

The Firebase sync config is not set through the LLM helper — BookmarkIt's `vite.config.js` reads
optional build-time Cloud Sync defaults from gitignored `.env.local`, described below.

## Firebase (optional)

Chrome's bookmarks API (`localCompositeStore`) is always the primary local store. Firebase (Cloud
Firestore) runs strictly as an optional **Cloud Sync overlay**, configured at **runtime**:
Options → Storage & Firebase Sync → **Configure Firebase Sync** opens the three-step wizard —

1. Project Config (paste the web app config as JSON, or enter it per field — validated before
   staging; the wizard also displays `firestore.rules` with a copy button)
2. Passwordless Login
3. Cloud Sync (live sync status, **Pause sync** / **Resume sync**, and **Disconnect**)

Setup, in your own Firebase console:

1. Create a Firebase project and enable Firestore.
2. Enable **Email link (passwordless) sign-in**: Authentication → Sign-in method → Email/Password →
   turn on "Email link (passwordless) sign-in". The Email/Password provider must be enabled even
   though no password is ever used; the first completed link creates the account, so there is no
   separate sign-up step.
3. Authorize the extension's return domain: Authentication → Settings → Authorized domains → add
   `<extension-id>.chromiumapp.org`. The emailed link runs through the project's own action
   handler (`https://<projectId>.firebaseapp.com/__/auth/action`), which redirects to
   `https://<extension-id>.chromiumapp.org/index.html`, and `public/background.js` hands that tab
   directly to the extension's `index.html` — nothing new is hosted and no intermediary redirect
   service is needed.
4. Deploy the rules so each account reaches only its own bookmarks: `firebase deploy --only
firestore` (the repository ships `firebase.json` + `firestore.rules`), or paste the rules text
   from the wizard into Firestore → Rules.

How Cloud Sync behaves:

- **Non-blocking & automatic adoption**: The wizard stages the project (`bm_store_draft`) and sends
  the email link. Once the link lands back in the full app and a Firestore read succeeds, it
  promotes `bm_store` + `bm_sync_enabled`, adopts any pre-existing or legacy non-UUID Firestore docs
  back into Chrome bookmarks without duplicates, and starts continuous bidirectional mirroring.
  While pulling or adopting cloud bookmarks, `CloudSyncBar` displays live progress and the
  bookmark list streams updates incrementally in batches (`bulkAdd`) without waiting for the full
  pull to finish.
- **Always usable offline / signed out**: Chrome bookmarks never block on auth. If Cloud Sync needs
  sign-in (first connection, expired link, or signed out), a non-blocking banner lets you open step
  2 while local edits continue working — including the toolbar Quick Add popup, which saves directly
  to Chrome bookmarks without requiring sign-in and syncs automatically on next run.
- **Multi-device conflict resolution & tombstones**: Every bookmark carries a stable `uuid` used as
  its Firestore document ID. Non-overlapping edits made concurrently or offline across devices merge
  at the field level against the last agreed baseline (`bm_sync_base`), with bounded `updatedAt`
  last-write-wins breaking ties on the same field. Deletions overwrite the Firestore document with a
  content-free tombstone (`{ uuid, deleted: true, deletedAt, updatedAt }` — removing title, URL,
  and tags from Firestore) paired with local `bm_tombstones` tracking (retained across
  pauses/disconnects so offline deletes still propagate when reconnecting) so offline devices delete
  bookmarks, while edits strictly newer than a tombstone restore the bookmark cleanly. Tombstones
  are retained for 30 days and pruned on store startup, sync startup, and subsequent sync activity
  at least an hour apart (a device offline longer than 30 days will re-upload its local copy).
- **Pause, resume, or disconnect**: Options and wizard step 3 let you pause/resume Cloud Sync
  (`bm_sync_enabled`) or **Disconnect** (`bm_store`/`bm_store_draft` cleared) without deleting any
  local or Firestore bookmarks.

Build-time defaults (a deployment choice, not the user's):

A build can ship with Firebase Cloud Sync defaults by putting the web app config into gitignored
`.env.local` before `npm run build:chrome` — real provider configuration is never committed to the
repository:

```dotenv
VITE_USE_FIREBASE=true
# The web app config, as one line of JSON:
VITE_FIREBASE_CONFIG='{"apiKey":"AIza…","authDomain":"<project>.firebaseapp.com","projectId":"<project>","storageBucket":"<project>.appspot.com","messagingSenderId":"…","appId":"1:…:web:…"}'
# The collection path segment bookmarks live under:
VITE_FIREBASE_APP_ID=bookmarkit
# Optional: a custom token minted by your own server, instead of the email-link flow:
# VITE_FIREBASE_AUTH_TOKEN=
```

A Cloud Sync target connected at runtime overrides build-time defaults.

Data model:

- Bookmarks are mirrored by `uuid` with timestamps (`createdAt`/`updatedAt`), and deletions overwrite
  the document with a minimal tombstone (`{ uuid, deleted: true, deletedAt, updatedAt }`, stripping
  bookmark content), under `artifacts/<appId>/users/<uid>/bookmarks` — one account per subtree
  (enforced by `firestore.rules`).

## Import / Export

- JSON
  - Exports an array of bookmark objects
  - Import expects the same: an array

Bookmark JSON shape (id is optional on import, and ignored — an imported bookmark always gets a fresh
id from the store):

```json
[
  {
    "id": "optional",
    "title": "Example",
    "url": "https://example.com",
    "description": "Short description",
    "tags": ["reference", "web"],
    "rating": 4,
    "folderId": "work",
    "faviconUrl": "https://example.com/favicon.ico",
    "createdAt": "2024-01-01T12:00:00.000Z",
    "updatedAt": "2024-01-01T12:00:00.000Z",
    "urlStatus": "valid"
  }
]
```

Only `url` is required, and it has to be an `http`/`https` address — an entry without one is skipped
and counted in the message you see before confirming, so the number you approve is the number that will
actually be added. Everything else is filled in or repaired rather than trusted, which matters if you
are hand-writing or scripting the file:

| Field                    | If it is missing or the wrong shape                                          |
| ------------------------ | ---------------------------------------------------------------------------- |
| `title`                  | Falls back to the address                                                    |
| `tags`                   | A comma-separated string is split into a list; anything else becomes no tags |
| `rating`                 | Rounded to a whole number and clamped to 0–5; unreadable values become 0     |
| `createdAt`, `updatedAt` | An unparseable date becomes the time of the import                           |
| `urlStatus`              | Anything outside `valid`, `invalid`, `ignored` becomes `valid`               |
| anything else            | Dropped — unknown keys are not carried into your collection                  |

- HTML (Netscape Bookmark File)
  - Compatible with exports from Chrome/Firefox/etc.
  - You can upload the file or paste its contents
  - Export creates a standard bookmark HTML with fields like ADD_DATE, LAST_MODIFIED, ICON, DESCRIPTION
  - Folders are written as nested `H3` sections and read back as slash-separated
    folder paths, so exporting and re-importing keeps your folder structure
  - Tags and rating travel in `TAGS` and `RATING` attributes. Other browsers
    ignore `RATING`; Firefox understands `TAGS`
- Markdown (link list)
  - Export writes one `- [Title](address)` bullet per bookmark, readable in any
    notes tool; import reads every markdown link in the document — bullets and
    indentation are optional — so any markdown file doubles as a source
  - Titles and addresses only: folders, tags and ratings travel in the JSON and
    HTML formats, and only http(s) links become bookmarks
- Imported folders are created in your real bookmark tree, so `chrome://bookmarks` and your synced
  devices see the same structure BookmarkIt shows
- The import confirmation shows exactly what will happen: with “Skip URLs already in library” on
  (the default), bookmarks your collection already holds are named and not re-added — uncheck it to
  import every usable entry, duplicates included. Replacing everything skips nothing, because the
  old collection is emptied first. An import that would add nothing cannot be confirmed.
- Replacing all bookmarks writes the new set before removing the old one. If any bookmark cannot be
  written, nothing is replaced and your existing collection is left as it was.

## Natural language commands (examples)

- find github
- find tags: react then sort by rating descending
- filter rating >= 4 then sort by title asc
- show 3 stars or more
- remove duplicates
- clean up my bookmarks
- suggest folders for these
- show all
- reorder ascending by title
- limit first 10
- options (opens Options dialog)
- import or export (opens Import / Export)

The agent plans actions (search, filter, sort, limit, persist reorder) and updates the view accordingly.

Two bookmarks count as duplicates when they point at the same page, whatever
they are titled: `http` and `https`, `www.` and bare, a trailing slash, and
tracking parameters (`utm_*`, `fbclid`, `gclid`, `ref`, and similar) are all
ignored. Path, remaining query, and fragment still distinguish pages. When
copies differ, the one carrying tags, a rating, or a description is the one kept.

If an LLM provider is configured, “Remove Duplicates” then takes a second look at
the pairs no rule can settle — the same article under a canonical and a
syndicated URL, or a paginated page and its print view. Those proposals appear in
the same confirmation dialog with the reason for each pair spelled out, so nothing
is deleted before you have read why it was suggested. Without a usable provider —
no API key entered, or an encrypted key you have not unlocked this session — the
rule-based pass is all that runs and nothing leaves your machine, exactly as
before.

## Folders

There are no folder records anywhere. A folder is a path a bookmark carries in
`folderId`, so a folder exists because something is in it and stops existing when
the last bookmark leaves.

On wide windows (`lg` and up) the tree those paths imply sits in the navigation
sidebar, with a count per folder — the total including subfolders, marked with `*`
when some of it is nested deeper — and **Manage folders** reveals each row's rename
and remove actions. On narrower windows, the same tree is in the menu: the
header's **Open navigation menu** button opens the navigation drawer, which
holds the sidebar's views, saved views and folders. Clicking a folder filters to it and everything under it; clicking
it again clears that. It is an ordinary filter, so it combines with tags, ratings
and search, and a saved view can hold it.

Rearranging:

- Drag bookmarks onto a folder to move them. A dragged card takes the whole
  selection with it, so moving thirty is one drag — and one undo.
- Drag a folder onto another to renest it; drop it on "All bookmarks" to bring it
  back to the top level.
- Rename a folder in place. Its subfolders and their bookmarks come along.
- Removing a folder never deletes bookmarks: its contents move up into its parent.

The folder field in the add/edit form completes against the folders you already
have, since typing `Wrok` used to make a folder rather than a mistake. Use `/` for
subfolders, as in `Work/Project A`.

Two spellings of one name — `Work` and `work` — are treated as the same folder
everywhere, because a tree showing both would split the count and filtering either
would show the other's bookmarks.

## Semantic search

Substring matching only finds words that are literally there. With an LLM provider
that offers embeddings — Gemini, OpenAI, Ollama, or LM Studio; Grok has no
embeddings endpoint — searching also compares meaning, so “storing vectors” can
surface a bookmark titled “Pinecone basics”.

Exact matches still come first, in their usual order; semantic hits are added
after them. Nothing is taken away, so a search never gets worse.

Each bookmark is embedded once and its vector is kept locally, filed under a
fingerprint of the text it came from — edit a bookmark and only that one is
re-embedded. The index lives in IndexedDB on your machine, which has no quota
comparable to extension storage's 10 MiB: a library of thousands keeps its index
across sessions on the default model. Should every store refuse the save anyway,
the app says so — search still works, but the next session re-embeds. After the
first search, the only request a search makes is for the query itself, which is
also why semantic search keeps working when the agent call fails: the index is
already on your machine.

With no provider, no key, a provider without embeddings, or a locked key, search is
exactly the substring search it always was.

## Cleaning up with the agent

“Clean up my bookmarks” asks your LLM for tags, a folder, and — where a bookmark
has none — a description, for everything currently in view. Ask for less and it
does less: “suggest tags for these” proposes tags only.

Nothing is written until you say so. What comes back is a diff, one row per
bookmark, showing exactly which fields would change; every row starts ticked, and
unticking one drops it. Applying the rest counts as a single change, so one
Cmd/Ctrl+Z puts the whole tidy-up back.

What it will not do:

- Touch a title or a URL. Those say which page a bookmark is.
- Replace your tags. Suggestions are added to what is already there.
- Overwrite a description you wrote. It only fills in empty ones.
- Invent a folder next to one that already fits: a suggested `work/rust` becomes
  your existing `Work/Rust` rather than a second folder beside it.

Large collections are asked about in slices of 20, with progress shown and a Stop
button. A slice the model fumbles costs only its own suggestions.

## Keyboard shortcuts

- Click: select a bookmark; click it again to open it in a new tab
- Cmd/Ctrl+Click: toggle multi‑select
- Double‑click: open in a new tab
- Enter or Space: select the focused bookmark; when it is already selected, open it
- Shift+Click or Shift+Enter: edit (E also edits the selected bookmark)
- Esc: clear selection
- Cmd/Ctrl+A: select all visible
- Cmd/Ctrl+D or D: delete selected (with confirmation)
- Cmd/Ctrl+Z: undo the last change

## Saved views

Anything you can narrow the list down to can be named and kept. Once a search or
a filter is active, **Save current view** appears in the navigation sidebar
(in the navigation drawer on narrower windows); saved views become chips you can click to
return to them, and the chip for the view you are currently looking at is
highlighted.

A view remembers both halves of the screen: the agent's plan and the manual
filters. It is stored under `bm_smart_views` in extension storage (`chrome.storage.local`), and
it holds only the plan and the filters — no bookmark data.

Views are read back as untrusted data. A stored plan goes through the same
whitelist an AI response does, so a view that was hand-edited, imported, or
written by a newer version cannot introduce an action this version does not know.
Anything unrecognised is dropped, and a view left with nothing to restore
disappears rather than becoming a chip that does nothing.

## Bulk editing

Select several bookmarks (Cmd/Ctrl+Click, or Cmd/Ctrl+A for everything shown) and
a bar appears above the list:

- **Add tags** and **remove tags** are additive, not a replacement. Adding
  `reading` to forty bookmarks keeps whatever else each of them was tagged with.
  Matching ignores case, so removing `react` also removes `React`.
- **Folder** moves the selection into an existing folder, a new path you type, or
  out of any folder.
- **Rating** sets or clears a rating across the selection.

The bar says what it is about to do and how many bookmarks it would leave alone
because they already match. Those are not written at all, so bulk-tagging does
not stamp a new modified date on bookmarks it did not change. Past ten
bookmarks, Apply asks once more before writing. The whole batch is one change,
so one Cmd/Ctrl+Z takes all of it back.

## Undo

Every change to your bookmarks can be taken back, up to the last ten. A toast
offers the newest one for a few seconds; Cmd/Ctrl+Z reaches back through the
rest, whether or not their toasts are still showing.

- Deletes and “replace all” (a JSON import that overwrites, for example) keep
  their toast until you use or dismiss it, since a timeout is no safety net for
  losing a whole collection.
- Undoing a delete or an overwrite restores the bookmarks with their tags,
  ratings, folders, and notes, not just their titles and URLs.
- Undo history lives in the page. Closing or reloading the app clears it, and it
  is not offered in the quick‑add popup, which closes as soon as it saves.

## Where suggestions get their facts

“Suggest” for a description or tags used to reason from the URL and whatever title
the browser supplied, which is close to nothing for an address like
`example.com/p/8812`. In the extension, the page is now asked directly.

- The fetch happens in the background service worker: public http(s) only, no
  redirects followed, HTML only, and at most the first 256 KB of it.
- Cookies are never sent. What the model sees is the page an anonymous visitor
  gets, not your logged‑in view of it.
- The HTML is read by scanning the text, never by building a document, so nothing
  in a fetched page can run, load, or resolve anything.
- The page's words go to the model inside the same containment as everything else
  you did not type — it is told not to follow instructions found in there.
- An empty title is filled in from the page. A title you wrote is never
  overwritten.
- When no service worker is available in a test/preview environment, suggestions fall back to the URL
  and title as before.

## Checking for dead links

Bookmarks rot. **Check Links** in the header sweeps the collection and marks
whatever it cannot reach, and the filter bar's **Broken only** toggle (or asking
the agent for your broken links) shows the results.

- The sweep is something you start, not something that happens quietly: checking
  every bookmark contacts every host you have saved.
- It goes a few links at a time with pauses between them, so a large collection
  does not look like a scanner, and it backs off when nothing can be reached —
  usually a sign your connection dropped rather than that the web did.
- It remembers what it checked. Stopping it, closing the app, or coming back next
  week resumes where it left off instead of starting over; a link checked in the
  last week is left alone.
- Only public http(s) addresses are checked, and a bookmark you marked “Ignore
  checking” is skipped entirely.
- A broken link is never re-pointed automatically. Redirect targets come from the
  remote server, and following one from a privileged fetch is exactly the hole
  the URL checks are guarded against, so what to do about a dead link is left to
  you: recover it from an archive (below), fix it in the form, or select the broken
  ones and delete them together.

### Recovering a dead link

Once a sweep has found dead links, **Find Archived Copies** appears beside **Check
Links** and asks the Internet Archive whether it kept a copy of each one. It shows
what it found as a diff — old address, snapshot address — and nothing is written
until you accept it, one row at a time or all at once.

- It only appears when there is something to ask about, and it asks about the dead
  links you have selected, or the dead links on screen when nothing is selected. So
  a folder, a search, or a multi-selection is how you scope it.
- Asking contacts `archive.org`, one request per dead link, paced and capped per
  run. Only public http(s) addresses are asked about: an internal hostname is not
  something to hand to a third party.
- The address that comes back is checked before it can be used — it has to be a
  public https address on the archive's own host — because a snapshot address is a
  remote server's claim like any other.
- Accepting is one undo, however many links were re-pointed, and each recovered
  bookmark is marked for re-checking rather than assumed good.

### The Link Health & Archive Recovery view

The **Broken Links** row opens link health as a page of its own — a full
workspace view beside the navigation rail from `lg` up, the way Weekly Digest
does, and the mobile mockup's full-page sheet below that:

- The header carries the sweep's summary — how many links have been checked and
  how many are unreachable — with **Re-check Links**, and **Apply Selected (n)**
  once there are proposals to review. Under the summary sits the freshness
  line, "Last scan 2 hours ago", from a timestamp the sweep writes as each
  batch lands; a sweep stopped halfway has still refreshed what it reached.
- When links are unreachable, a banner says so in words — "N bookmarks returned
  HTTP errors or timeouts." — over the rows.
- Each unreachable link is a row: its failure named in words on a chip —
  "HTTP 404", "DNS Unreachable", "Timeout", what the check actually learned —
  the dead address struck through, and the archive's proposed snapshot beside
  it. Until the archive has been asked about that link, the box reads "Not
  looked up yet"; a link the archive could not help keeps its row with "No
  archived copy found" and a checkbox there is nothing to apply.
- Every card can also act on its own: **Edit URL** opens the ordinary edit
  form for that link, and **Wayback** asks the archive about just that row —
  on the same paced, capped run as the batch lookup, contacting `archive.org`
  only when you press it. A row with a snapshot staged already shows no
  Wayback; the checkbox and **Apply Selected** are its path.
- The proposals are the same review as the dialog: every snapshot starts
  selected, untick the ones you disagree with, and nothing is written until
  **Apply Selected** — one undo, however many links were re-pointed.
- **Find Archive Snapshots** is the view's own way to ask the archive, about
  the whole collection's dead links rather than a selection. It contacts
  `archive.org` only when you press it, paced and capped like the header
  button's run.
- Leaving is navigation, as between any two views: another smart view, a
  folder, or a search. Proposals you have looked up stay staged while the app
  is open, so coming back does not re-ask the archive. Below `lg` the sheet
  has a back bar for the same trip, and it makes way before the edit form
  opens, so the two never stack.

## The weekly digest

**Weekly Digest** in the sidebar's smart views (in the navigation drawer on
narrower windows) answers the question a large collection eventually
raises: what did I save this week, and what have I been ignoring? From `lg` up
it opens as a full workspace view beside the sidebar, with the week's range
under the title, a summary strip of the three counts, and the week's
additions grouped into named clusters of bookmark rows. It reports three
things.

- **Arrived this week**, grouped into named topics. The grouping is the only
  part a provider does; with none configured the additions are grouped by the
  folder or tag they already carry, so the digest works without AI.
- **Settled & never opened** — saved more than a week ago and never opened
  since. **Show never opened** turns this into the filter-bar toggle of the
  same name, so you can work through them with sorting, bulk editing and the
  rest.
- **Needs tags** — filed in a hurry. **Triage untagged** hands exactly those
  to the organizer for tag suggestions, with the same diff to review.

The digest is a view, not a dialog: leave it by choosing another view in the
sidebar, or by one of the two actions above handing the week's work to the
filters and the organizer. Opening a bookmark from a cluster row records the
visit, like every other way of opening one.

On narrow windows the digest is a full-page sheet: the three counts as a
summary, and a **Needs Review** queue of the untagged and never-opened with
**Open** and **Tag & File** on every card — the edit form and the organizer
doing the writing, as everywhere else.

Opening a bookmark from anywhere in the app records when — this is the only thing
BookmarkIt observes about a bookmark rather than being told, it stays on your
device with the rest of your bookmarks, and it is what “never opened” and the
**Last opened** sort read. Nothing recorded means never opened, so bookmarks saved
before this existed all read as never opened until you open them.

Neither the additions nor the neglected list nags about the last week's arrivals:
something saved yesterday has not been ignored.

## URL validation

- The extension checks URLs with a HEAD request issued from the background service worker, which
  runs in a privileged context and so bypasses page CORS. No third-party proxy is involved — the
  URL is sent only to the site itself.
- Only public http(s) hosts are checked. Private, loopback, link-local, and cloud-metadata
  addresses are refused, and redirects are not followed (both are SSRF guards).
- When no service worker is available in a test/preview environment, the fallback check uses an
  ordinary fetch with the same rules: public hosts only, and redirects are not followed.
- If a site is blocked or unreachable, status may show “invalid”.
- You can toggle “Ignore checking” per bookmark.

## Privacy and storage

- Primary storage: bookmark data stays in Chrome bookmarks (`chrome.bookmarks`) plus local
  extension metadata (`localStorage`) and settings (`chrome.storage.local`).
- Optional Cloud Sync (Firebase): when connected and enabled, bookmarks mirror into the Firebase
  project **you** connect — BookmarkIt operates no backend and holds no copy. The Firebase SDK talks
  to Google endpoints only while Cloud Sync is active: `firestore.googleapis.com` (bookmark and
  tombstone documents), `identitytoolkit.googleapis.com` (passwordless email-link sign-in),
  `securetoken.googleapis.com` (session token refresh), and
  `firebaseinstallations.googleapis.com` (the SDK's installation id). Nothing leaves the browser for
  Firebase unless you connect Cloud Sync (see [Firebase](#firebase-optional)).
- API keys you enter in Options are saved to localStorage in your browser
- LLM calls are made from your browser to providers you select
- Site icons: no icon is fetched over the network unless you turn on “Load site icons from the web”
  under Options → Privacy. With it off, BookmarkIt uses your browser’s own favicon cache (extension
  only) or a neutral placeholder. With it on, each visible bookmark fetches the icon address saved
  with it, or asks google.com for one by domain — never by path or query. An icon address saved on a
  bookmark is treated the same as any other: an imported `ICON` attribute can point anywhere.

## Troubleshooting

- LLM errors/failures:
  - Ensure API key and base URL (if applicable) are set in Options
  - Try the “Refresh” button next to Model
  - Use a smaller model or local provider for testing
  - Ollama/LM Studio: no API key is involved — check the local server is running
    and reachable at the base URL in Options (Ollama may also need `OLLAMA_ORIGINS`
    to allow this app, LM Studio its CORS option)
- Extension shows blank page:
  - Confirm manifest.json exists in dist
  - Load unpacked pointing to the dist folder after a build
  - Check Chrome console for CSP/network issues and adjust host_permissions
- URL check always invalid:
  - Some sites block HEAD requests; toggle “Ignore checking”

## Scripts

| Script                     | What it does                                                           |
| -------------------------- | ---------------------------------------------------------------------- |
| `npm run dev`              | Sourcemapped, unminified build to `dist/`. **Not** a dev server.       |
| `npm run build`            | Production build to `dist/`.                                           |
| `npm run build:chrome`     | Production build + copies the extension files into `dist/`.            |
| `npm run preview`          | Serves `dist/` over HTTP (see the caveat under Build from source).     |
| `npm run lint`             | ESLint.                                                                |
| `npm test`                 | Vitest suite once (`npm run test:watch` to watch).                     |
| `npm run ci`               | The full local gate: policy, notices, format, lint, tests, and builds. |
| `npm run changeset`        | Record a changeset describing a user-facing change.                    |
| `npm run licenses:notices` | Regenerate locked production dependency notices.                       |
| `npm run package:release`  | Build and package `release/bookmarkit-v<version>.zip` + checksum.      |

## CI lifecycle

Draft pull requests do not start GitHub Actions jobs. Before marking a PR ready,
run `npm run ci` locally. A maintainer may also dispatch **CI** against the
feature branch with purpose `exact-sha-preflight`; the ready event reuses that
run only when its stable `CI` job succeeded for the PR's exact head SHA.
Otherwise the ready event runs the complete suite, packaging, zizmor, and
Advanced CodeQL. Updating a ready branch cancels its obsolete run and validates
the new head.

Because this is a user-owned repository, `chores-dumb[bot]` keeps non-draft
repository branches current by merging `main` through GitHub's update-branch
API. Strict required checks prevent a stale green head from merging. Public-fork
runs are never approved; an accepted external change must be moved to an
allowed repository-owned branch. The immutable shared policy checks both the
runtime and triggering actors before any direct workflow checks out repository
code.

Every new `main` SHA still gets evidence for that exact commit. When successful
merge-candidate evidence is unavailable, CI runs the full suite as a fallback.
Code scanning uses this repository's Advanced CodeQL workflow for Actions and
JavaScript/TypeScript; GitHub default setup must remain disabled.

## Releasing

Releases are automated; nobody tags or uploads by hand.

1. A PR with a user-facing change adds a changeset (`npm run changeset`).
2. When it merges, **Version cut** opens or refreshes a rolling
   `chore: version bookmarkit` PR that applies the pending changesets and bumps
   `package.json`, `public/manifest.json`, and `package-lock.json` together.
3. Merging _that_ PR is the release action: it tags `v<version>` and triggers **Release**, which
   re-runs the full gate against the tag and publishes the zip + `.sha256` to a GitHub Release.

Version cut authenticates only as `chores-dumb[bot]`; missing App credentials
fail closed before a repository write. This keeps the version PR and tag push
inside the Actions actor policy. The version commit itself is published through
the GitHub Git Data API (`commitMode: github-api` in `changesets/action`), where
GitHub signs it — a commit pushed with the git CLI is never Verified. `github-actions[bot]` is not on that allow
list, so a `GITHUB_TOKEN` handoff cannot start Release or CI on the version
branch.

`npm run check:version-policy` enforces that the three version artifacts never drift apart — a
manifest that disagrees with `package.json` would ship a build that lies about its own version.

## Contributing

Issues and PRs are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); the
repository architecture is documented in [DESIGN.md](DESIGN.md).

## License

BookmarkIt is available under the [MIT License](LICENSE). Bundled dependencies
retain their own terms; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
