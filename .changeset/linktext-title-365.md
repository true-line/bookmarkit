---
"bookmarkit": patch
---

Right-clicking a link now titles the bookmark with the link's own text (#365). The context-menu handler used the page's text selection as the link's title, so a link right-clicked with nothing selected got no title (the popup fell back to the address) and unrelated text selected elsewhere on the page became the bookmark's title. Chrome's context-menu event never carries a link's text, so quick-add now reads the clicked frame once — at the menu click — for the anchor pointing at the link's address and uses its text; the selection is never used, and a link whose anchor cannot be found keeps the address fallback. This adds the `scripting` permission: the lookup is the only code BookmarkIt runs in a page, and it runs only on that menu click.
