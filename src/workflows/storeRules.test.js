import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(join(root, path), "utf8");

// #360 requirement 7: the repository ships Firestore rules that limit each
// signed-in user to artifacts/{appId}/users/{uid}, plus the firebase.json that
// deploys them. The files are content-tested so the security shape cannot rot
// quietly — the same reason the CI lifecycle is tested beside its workflows.

const rules = read("firestore.rules");
const firebaseJson = read("firebase.json");

describe("shipped Firestore rules (#360)", () => {
  test("limits every account to its own artifacts/{appId}/users/{uid} subtree", () => {
    expect(rules).toContain("match /artifacts/{appId}/users/{uid}/{document=**}");
    expect(rules).toMatch(
      /allow read, write:\s*if request\.auth != null && request\.auth\.uid == uid;/u
    );
  });

  test("closes everything outside that subtree, root included", () => {
    expect(rules).toContain("match /{document=**}");
    expect(rules).toMatch(/allow read, write:\s*if false;/u);
  });

  test("requires authentication before any access", () => {
    expect(rules).toContain("request.auth != null");
    // No rule may hand out access without the auth check — the deny-all catch
    // must not be the only thing keeping strangers out.
    expect((rules.match(/allow read, write/gu) || []).length).toBe(2);
  });

  test("firebase.json deploys the rules file for the CLI path", () => {
    const config = JSON.parse(firebaseJson);
    expect(config).toEqual({ firestore: { rules: "firestore.rules" } });
  });
});
