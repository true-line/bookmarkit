---
"bookmarkit": patch
---

Idle states no longer read as lookups that already failed (#366). Options → Model claimed "The endpoint returned no models" the moment the dialog opened, before any request had gone out; the hint now reads "Enter your API key, then Refresh — or type the model id." until a model-list ask has concluded for exactly the staged options, and keeps the failure sentence for an ask that genuinely came back empty. The Broken Links page showed "No archived copy found" on every row before the archive had been asked; a row now reads "Not looked up yet" until its first lookup, and "No archived copy found" only once an ask about that link answered empty. That ask is tracked per address, not per bookmark: editing a bookmark to a new address un-asks it, so the row reads idle again and the next Find Archive Snapshots asks about the address it actually has.
