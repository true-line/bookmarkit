// #409: the per-bookmark identity that survives browsers and devices.
//
// Chrome mints its bookmark ids fresh on every device, so the cloud sync layer
// needs an identity it can carry through Firestore unchanged: a uuid, minted
// once per bookmark, kept in the metadata, and reused forever after. The
// composite store mints it — on create, on bulk write, and as a backfill on
// read for entries that predate it — and the sync engine will treat it as the
// bookmark's name in the cloud, in place of any browser id.

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A fresh random uuid (v4). */
export const mintBookmarkUuid = () => crypto.randomUUID();

/** Whether value is a uuid this app mints — anything else is re-minted, never stored as identity. */
export const isBookmarkUuid = (value) => typeof value === "string" && uuidPattern.test(value);
