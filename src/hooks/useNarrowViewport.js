import { useEffect, useState } from "react";

// #367: under the stylesheet's 40rem line every view renders one column, so
// the header's view selector has nothing to offer and the action strip keeps
// only what has no other home. The breakpoint is the stylesheet's, exactly —
// like useSidebarViewport's `lg`, the hook and the CSS must not disagree
// about where one becomes the other.
//
// It reads the query before the first render, so the first paint already has
// the right chrome instead of swapping it after mount.

const NARROW_QUERY = "(max-width: 640px)";

/** True while the viewport is under the stylesheet's 40rem line. */
export function useNarrowViewport() {
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window.matchMedia === "function" ? window.matchMedia(NARROW_QUERY).matches : false
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(NARROW_QUERY);
    const sync = () => setIsNarrow(query.matches);
    sync();
    // Older engines only expose addListener; neither path throws on the other.
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", sync);
      return () => query.removeEventListener("change", sync);
    }
    if (typeof query.addListener === "function") {
      query.addListener(sync);
      return () => query.removeListener(sync);
    }
    return undefined;
  }, []);

  return isNarrow;
}
