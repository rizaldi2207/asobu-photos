import { useEffect, useState, useCallback } from "react";
import { motion } from "framer-motion";
import { Photos, Albums as AlbumsApi } from "../api/client.js";
import { useToast } from "../components/Toast.jsx";
import MasonryGrid from "../components/MasonryGrid.jsx";
import Lightbox from "../components/Lightbox.jsx";
import ShareModal from "../components/ShareModal.jsx";
import SelectionBar from "../components/SelectionBar.jsx";
import AlbumChooser from "../components/AlbumChooser.jsx";
import usePhotoSelection, { runBulk } from "../components/usePhotoSelection.js";
import { IconHeart, IconAlbums } from "../components/icons.jsx";

const pageMotion = {
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
  transition: { duration: 0.3 },
};

export default function Favorites() {
  const toast = useToast();
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lightbox, setLightbox] = useState(null);
  const [shareTarget, setShareTarget] = useState(null);
  const [albumChooser, setAlbumChooser] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const sel = usePhotoSelection(photos);

  const load = useCallback(() => {
    setLoading(true);
    Photos.favorites()
      .then(setPhotos)
      .catch(() => toast("Could not load favorites", "error"))
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  // Un-favoriting from this view removes it from the list.
  const toggleFavorite = async (photo) => {
    const updated = await Photos.toggleFavorite(photo.id);
    if (!updated.isFavorite) {
      setPhotos((ps) => ps.filter((p) => p.id !== photo.id));
      setLightbox(null);
    }
  };

  // Bulk un-favorite: everything here is a favorite, so toggling removes it.
  const bulkUnfavorite = async () => {
    setBulkBusy(true);
    const { ok, failed } = await runBulk(sel.selectedPhotos, (p) => Photos.toggleFavorite(p.id));
    const removed = new Set(ok.map((p) => p.id));
    setPhotos((ps) => ps.filter((p) => !removed.has(p.id)));
    setBulkBusy(false);
    if (failed.length) toast(`${failed.length} item(s) could not be updated`, "error");
    else toast("Removed from favorites", "success");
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

  return (
    <motion.div {...pageMotion}>
      <header className="page-head">
        <div>
          <span className="eyebrow">Curated</span>
          <h1 className="page-title">Favorites</h1>
          <p className="page-sub">
            <span className="count-tag">{photos.length}</span> photos you loved
          </p>
        </div>
      </header>

      {loading ? (
        <div className="center-state">
          <div className="spin" />
        </div>
      ) : photos.length === 0 ? (
        <div className="center-state">
          <div className="empty-art">💛</div>
          <div className="empty-title">No favorites yet</div>
          <p>Tap the heart on any photo to keep it here.</p>
        </div>
      ) : (
        <MasonryGrid
          photos={photos}
          onOpen={(i) => setLightbox(i)}
          onToggleFavorite={toggleFavorite}
          onShare={(p) => setShareTarget({ kind: "photo", id: p.id, label: p.originalName })}
          selectedIds={sel.selected}
          onLongPress={sel.select}
          onToggleSelect={sel.toggle}
        />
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

      <SelectionBar
        count={sel.count}
        allSelected={sel.allSelected}
        onSelectAll={sel.selectAll}
        onClear={sel.clear}
        busy={bulkBusy}
        escapeDisabled={albumChooser}
      >
        <button className="sel-action" onClick={() => setAlbumChooser(true)} disabled={bulkBusy}>
          <IconAlbums width={17} height={17} />
          <span>Add to album</span>
        </button>
        <button className="sel-action sel-danger" onClick={bulkUnfavorite} disabled={bulkBusy}>
          <IconHeart width={17} height={17} />
          <span>Unfavorite</span>
        </button>
      </SelectionBar>

      <AlbumChooser
        open={albumChooser}
        count={sel.count}
        onClose={() => setAlbumChooser(false)}
        onChoose={bulkAddToAlbum}
      />
    </motion.div>
  );
}
