// A just-enough IndexedDB for tests: one object store over a Map, resolved
// through microtasks the way the real event loop would order them. Every open
// answers with its own request, the way the real database answers each one.
// `refuse` makes the database fail to open, the way a blocked or disabled one
// does.
export const fakeIndexedDB = ({ refuse = false } = {}) => {
  const data = new Map();
  const fire = (target, event) => queueMicrotask(() => target[event]?.());
  return {
    data,
    open: () => {
      const open = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onerror: null,
        onsuccess: null,
      };
      queueMicrotask(() => {
        if (refuse) {
          open.error = new Error("IndexedDB refused");
          fire(open, "onerror");
          return;
        }
        const store = {
          get: (key) => {
            const request = {
              result: data.get(key),
              error: null,
              onsuccess: null,
              onerror: null,
            };
            fire(request, "onsuccess");
            return request;
          },
          put: (value, key) => {
            data.set(key, value);
            return { result: key, error: null, onsuccess: null, onerror: null };
          },
        };
        // One object, handed back by identity: the caller assigns oncomplete
        // on the same transaction this queued microtask will fire it on.
        open.result = {
          close: () => {},
          transaction: () => {
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore: () => store,
            };
            fire(tx, "oncomplete");
            return tx;
          },
        };
        fire(open, "onsuccess");
      });
      return open;
    },
  };
};
