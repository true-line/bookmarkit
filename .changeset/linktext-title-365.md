---
"bookmarkit": patch
---

Right-clicking a link now titles the bookmark with the link's own text (#365). The context-menu handler read the page selection where Chrome reports the link's text (`OnClickData.linkText`), so a link right-clicked with nothing selected got no title (the popup fell back to the address) and unrelated text selected elsewhere on the page became the bookmark's title.
