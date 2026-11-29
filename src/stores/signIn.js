// #369: The pieces of the passwordless email-link round trip that the app
// touches outside the Firebase store, kept SDK-free so the hook can use them
// without pulling the Firebase chunks into the first paint.

// The two ways firebaseStore's init() can stop short of an open collection.
// Both are signals for the app to answer — the sign-in screen, the refusal
// notice — not failures: retrying either could not succeed, so reporting them
// as load errors would leave the user on a dead end.
export const SIGN_IN_REQUIRED = "store/sign-in-required";
export const SIGN_IN_LINK_REFUSED = "store/sign-in-link-refused";

// The email rides the round trip in the app's own storage — not the SDK's
// web-localStorage default — because signInWithEmailLink() needs the same
// address that requested the link, and the refusal screen has to be able to
// name what was typed. Saved when a link is sent, read when the link lands
// back in the app, cleared once it has completed.

const SIGN_IN_EMAIL_KEY = "bookmarkit.signin.email";

export const saveSignInEmail = (email) => {
  try {
    localStorage.setItem(SIGN_IN_EMAIL_KEY, email);
  } catch {
    // A storage-less context cannot take part in the round trip; the store's
    // completion says so when the link lands without an address.
  }
};

export const clearSignInEmail = () => {
  try {
    localStorage.removeItem(SIGN_IN_EMAIL_KEY);
  } catch {
    // Nothing worth reporting: a stale address the next send overwrites.
  }
};

export const savedSignInEmail = () => {
  try {
    return localStorage.getItem(SIGN_IN_EMAIL_KEY) || null;
  } catch {
    return null;
  }
};
