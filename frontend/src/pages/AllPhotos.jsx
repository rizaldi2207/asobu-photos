import { useEffect, useState, useCallback, useRef } from "react";
import { motion } from "framer-motion";
import { Photos, Albums as AlbumsApi } from "../api/client.js";
import { useToast } from "../components/Toast.jsx";
import MasonryGrid from "../components/MasonryGrid.jsx";
import Lightbox from "../components/Lightbox.jsx";
import ShareModal from "../components/ShareModal.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import SortControl from "../components/SortControl.jsx";
import SelectionBar from "../components/SelectionBar.jsx";
import AlbumChooser from "../components/AlbumChooser.jsx";
import usePhotoSelection, { runBulk } from "../components/usePhotoSelection.js";
import { IconShare, IconHeart, IconAlbums, IconTrash } from "../components/icons.jsx";

const PAGE = 60;

const pageMotion = {
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
  transition: { duration: 0.3 },
};

export default function AllPhotos() {
  const toast = useToast();
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true); // initial load
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [lightbox, setLightbox] = useState(null);
  const [shareTarget, setShareTarget] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [sort, setSort] = useState("date");
  const [order, setOrder] = useState("desc");
  const [albumChooser, setAlbumChooser] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const sel = usePhotoSelection(photos);

  const offsetRef = useRef(0);
  const loadingRef = useRef(false);
  const sentinelRef = useRef(null);

  // Fetch one page. `reset` reloads from the top (initial mount / after upload).
  const fetchPage = useCallback(
    async (reset) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      const offset = reset ? 0 : offsetRef.current;
      reset ? setLoading(true) : setLoadingMore(true);
      try {
        const batch = await Photos.list({ limit: PAGE, offset, sort, order });
        offsetRef.current = offset + batch.length;
        setHasMore(batch.length === PAGE);
        setPhotos((prev) => {
          const base = reset ? [] : prev;
          const seen = new Set(base.map((p) => p.id));
          return [...base, ...batch.filter((p) => !seen.has(p.id))];
        });
      } catch {
        toast("Could not load photos", "error");
      } finally {
        loadingRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [toast, sort, order]
  );

  useEffect(() => {
    fetchPage(true);
    const onChange = () => fetchPage(true);
    window.addEventListener("photos:changed", onChange);
    return () => window.removeEventListener("photos:changed", onChange);
  }, [fetchPage]);

  // Infinite scroll: load the next page as the sentinel nears the viewport.
  // Re-attaching when photos.length changes keeps loading until the viewport fills.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loadingRef.current) fetchPage(false);
      },
      { rootMargin: "800px" }
    );
    io.observe(node);
    return () => io.disconnect();
  }, [hasMore, fetchPage, photos.length]);

  const toggleFavorite = async (photo) => {
    const updated = await Photos.toggleFavorite(photo.id);
    setPhotos((ps) => ps.map((p) => (p.id === updated.id ? updated : p)));
  };

  const confirmDeletePhoto = async () => {
    const photo = pendingDelete;
    if (!photo) return;
    setDeleting(true);
    try {
      await Photos.remove(photo.id);
      const remaining = photos.filter((p) => p.id !== photo.id);
      setPhotos(remaining);
      offsetRef.current = Math.max(0, offsetRef.current - 1);
      setLightbox((idx) =>
        idx == null ? idx : remaining.length === 0 ? null : Math.min(idx, remaining.length - 1)
      );
      toast("Photo deleted", "success");
      setPendingDelete(null);
    } catch {
      toast("Could not delete photo", "error");
    } finally {
      setDeleting(false);
    }
  };

  // ---- Bulk actions on the current selection ----
  const selAllFav = sel.selectedPhotos.length > 0 && sel.selectedPhotos.every((p) => p.isFavorite);

  const bulkFavorite = async () => {
    const target = !selAllFav;
    const todo = sel.selectedPhotos.filter((p) => p.isFavorite !== target);
    setBulkBusy(true);
    const updated = new Map();
    const { failed } = await runBulk(todo, async (p) => {
      const u = await Photos.toggleFavorite(p.id);
      updated.set(u.id, u);
    });
    setPhotos((ps) => ps.map((p) => updated.get(p.id) || p));
    setBulkBusy(false);
    if (failed.length) toast(`${failed.length} item(s) could not be updated`, "error");
    else toast(target ? "Added to favorites" : "Removed from favorites", "success");
  };

  const bulkAddToAlbum = async (album) => {
    try {
      await AlbumsApi.addPhotos(album.id, [...sel.selected]);
      toast(`Added ${sel.count} item${sel.count > 1 ? "s" : ""} to "${album.name}"`, "success");
      setAlbumChooser(false);
      sel.clear();
    } catch {
      toast("Could not add to album", "error");
    }
  };

  const bulkDelete = async () => {
    setBulkBusy(true);
    const { ok, failed } = await runBulk(sel.selectedPhotos, (p) => Photos.remove(p.id));
    const removed = new Set(ok.map((p) => p.id));
    setPhotos((ps) => ps.filter((p) => !removed.has(p.id)));
    offsetRef.current = Math.max(0, offsetRef.current - removed.size);
    setBulkBusy(false);
    setConfirmBulkDelete(false);
    if (failed.length) toast(`${failed.length} item(s) could not be deleted`, "error");
    else toast(`Deleted ${removed.size} item${removed.size > 1 ? "s" : ""}`, "success");
  };

  return (
    <motion.div {...pageMotion}>
      <header className="page-head">
        <div>
          <span className="eyebrow">Your library</span>
          <h1 className="page-title">All Photos</h1>
          <p className="page-sub">
            <span className="count-tag">{photos.length}</span>
            {hasMore ? "+" : ""} memories in your gallery
          </p>
        </div>
        <div className="head-actions">
          <SortControl
            sort={sort}
            order={order}
            onChange={(s, o) => {
              setSort(s);
              setOrder(o);
            }}
          />
          {photos.length > 0 && (
            <button
              className="btn"
              onClick={() => setShareTarget({ kind: "all", label: "Entire gallery" })}
            >
              <IconShare width={17} height={17} />
              Share gallery
            </button>
          )}
        </div>
      </header>

      {loading ? (
        <div className="center-state">
          <div className="spin" />
        </div>
      ) : photos.length === 0 ? (
        <div className="center-state">
          <div className="empty-art">🖼️</div>
          <div className="empty-title">No photos yet</div>
          <p>Hit the Upload button to add your first images.</p>
        </div>
      ) : (
        <>
          <MasonryGrid
            photos={photos}
            onOpen={(i) => setLightbox(i)}
            onToggleFavorite={toggleFavorite}
            onShare={(p) =>
              setShareTarget({ kind: "photo", id: p.id, label: p.originalName })
            }
            onDelete={setPendingDelete}
            selectedIds={sel.selected}
            onLongPress={sel.select}
            onToggleSelect={sel.toggle}
          />
          {/* Sentinel + loader for infinite scroll */}
          <div ref={sentinelRef} className="scroll-sentinel">
            {loadingMore && <div className="spin" />}
          </div>
        </>
      )}

      <Lightbox
        photos={photos}
        index={lightbox}
        onClose={() => setLightbox(null)}
        onNavigate={setLightbox}
        onToggleFavorite={toggleFavorite}
        onShare={(p) => setShareTarget({ kind: "photo", id: p.id, label: p.originalName })}
      />
      <ShareModal target={shareTarget} onClose={() => setShareTarget(null)} />

      <ConfirmDialog
        open={!!pendingDelete}
        danger
        title="Delete permanently?"
        message={
          pendingDelete
            ? `"${pendingDelete.originalName}" will be removed from your library and storage. This cannot be undone.`
            : ""
        }
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={confirmDeletePhoto}
        onCancel={() => setPendingDelete(null)}
      />

      <SelectionBar
        count={sel.count}
        allSelected={sel.allSelected}
        onSelectAll={sel.selectAll}
        onClear={sel.clear}
        busy={bulkBusy}
        escapeDisabled={albumChooser || confirmBulkDelete}
      >
        <button className="sel-action" onClick={bulkFavorite} disabled={bulkBusy}>
          <IconHeart width={17} height={17} fill={selAllFav ? "currentColor" : "none"} />
          <span>{selAllFav ? "Unfavorite" : "Favorite"}</span>
        </button>
        <button className="sel-action" onClick={() => setAlbumChooser(true)} disabled={bulkBusy}>
          <IconAlbums width={17} height={17} />
          <span>Add to album</span>
        </button>
        <button
          className="sel-action sel-danger"
          onClick={() => setConfirmBulkDelete(true)}
          disabled={bulkBusy}
        >
          <IconTrash width={17} height={17} />
          <span>Delete</span>
        </button>
      </SelectionBar>

      <AlbumChooser
        open={albumChooser}
        count={sel.count}
        onClose={() => setAlbumChooser(false)}
        onChoose={bulkAddToAlbum}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        danger
        title={`Delete ${sel.count} item${sel.count === 1 ? "" : "s"}?`}
        message="The selected items will be removed from your library, every album, and storage. This cannot be undone."
        confirmLabel="Delete"
        busy={bulkBusy}
        onConfirm={bulkDelete}
        onCancel={() => setConfirmBulkDelete(false)}
      />
    </motion.div>
  );
}
