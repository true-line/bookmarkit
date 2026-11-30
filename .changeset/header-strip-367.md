---
"bookmarkit": patch
---

The header no longer duplicates the drawer's maintenance actions on small windows (#367). Below `lg` — where the navigation drawer's footer already holds Check Links, Remove Duplicates, Import / Export and Options — the header's action strip keeps only what has no second home: the contextual clear-search and, above the 40rem line, the view selector. Under 40rem every bookmark view renders one column anyway, so the selector leaves the strip there too; at phone widths the header is the mobile mockup's — top bar and filter row, no strip, and no controls scrolling sideways with the scrollbar hidden. On `lg` windows and up the header is unchanged.
