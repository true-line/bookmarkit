---
"bookmarkit": patch
---

Firebase passwordless email-link sign-in now returns directly to the Chrome extension via `https://<extension-id>.chromiumapp.org/index.html` without an intermediary service. Because Chrome blocks web-origin redirects to `chrome-extension://` URLs (`about:blank#blocked`), the extension sends `https://<extension-id>.chromiumapp.org/index.html` as the `continueUrl` and the background service worker intercepts that return navigation and hands the tab straight to `chrome-extension://<extension-id>/index.html` with the sign-in parameters intact.
