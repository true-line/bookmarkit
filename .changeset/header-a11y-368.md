---
"bookmarkit": patch
---

The header's controls now keep the stylesheet's promises (#368). The segmented view selector sat below the 44px touch floor on narrow viewports and coarse pointers — its buttons stayed 28px tall where every control is promised to be a 44px target; the floor now covers it, standing beside (and after) the 28px desktop reading in index.css, where the cascade keeps it in the app and in Storybook alike. The Import/Export action also had two accessible names — "Import/Export" on the header's button, "Import / Export" on the rail's and the drawer's row — so a voice-control user could reach only one of the three entrances; the header button now uses "Import / Export", as does the help tip and the README that named it.
