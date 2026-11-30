// #369, the extension's round trip: the pieces of the passwordless sign-in
// that differ between this app's two surfaces. Chrome blocks web-origin
// redirects to a chrome-extension:// URL (about:blank#blocked), so in the
// extension sendSignInLinkToEmail() sets continueUrl to
// https://<extension-id>.chromiumapp.org/index.html. When Firebase's
// /__/auth/action redirects the tab back to that address, public/background.js
// intercepts the navigation and hands the tab directly to
// chrome-extension://<extension-id>/index.html with the sign-in query
// parameters intact so init() completes signInWithEmailLink() on arrival.

// True when this page belongs to an installed extension.
export const isExtensionContext = () =>
  typeof chrome !== "undefined" && Boolean(chrome?.runtime?.id);

// The continueUrl the emailed link carries in the extension: the extension's
// chromiumapp.org web address, which Firebase authorizes as an ordinary
// domain and which public/background.js hands back to the extension's index.html.
export const extensionReturnUrl = () => `https://${chrome.runtime.id}.chromiumapp.org/index.html`;
