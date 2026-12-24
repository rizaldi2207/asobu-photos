import { useCallback, useEffect, useMemo, useState } from "react";

// Multi-select state for a gallery page. Selection mode is simply "at least one
// item selected": a long-press on a card selects it (entering the mode), plain
// clicks then toggle, and clearing the last item leaves the mode.
export default function usePhotoSelection(photos) {
  const [selected, setSelected] = useState(() => new Set());

  // Drop ids that are no longer in the list (deleted, removed, re-sorted reload).
  useEffect(() => {
    setSelected((s) => {
      if (s.size === 0) return s;
      const present = new Set(photos.map((p) => p.id));
      let changed = false;
      const next = new Set();
      for (const id of s) {
        if (present.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : s;
    });
  }, [photos]);

  const toggle = useCallback((photo) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(photo.id)) next.delete(photo.id);
      else next.add(photo.id);
      return next;
    });
  }, []);

  const select = useCallback((photo) => {
    setSelected((s) => (s.has(photo.id) ? s : new Set(s).add(photo.id)));
  }, []);

  const clear = useCallback(() => setSelected(new Set()), []);

  const selectAll = useCallback(() => {
    setSelected(new Set(photos.map((p) => p.id)));
  }, [photos]);

  const selectedPhotos = useMemo(
    () => photos.filter((p) => selected.has(p.id)),
    [photos, selected]
  );

  return {
    selected,
    selectedPhotos,
    count: selected.size,
    active: selected.size > 0,
    allSelected: photos.length > 0 && selected.size === photos.length,
    toggle,
    select,
    clear,
    selectAll,
  };
}

// Run `fn` over items with a small concurrency cap so bulk actions don't fire
// hundreds of requests at once. Resolves to { ok: [...items], failed: [...items] }.
export async function runBulk(items, fn, concurrency = 4) {
  const ok = [];
  const failed = [];
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const item = items[i++];
      try {
        await fn(item);
        ok.push(item);
      } catch {
        failed.push(item);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return { ok, failed };
}
