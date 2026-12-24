import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Albums } from "../api/client.js";
import { useToast } from "./Toast.jsx";
import { IconClose, IconAlbums, IconPlus } from "./icons.jsx";
import "./modal.css";
import "./selection.css";

// Pick a target album (or create one) for a bulk "Add to album" action.
// `onChoose(album)` is awaited; the modal shows a busy state meanwhile.
// `excludeId` hides the current album when used from an album page.
export default function AlbumChooser({ open, count, excludeId, onClose, onChoose }) {
  const toast = useToast();
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");

  useEffect(() => {
    if (!open) return;
    setNewName("");
    setLoading(true);
    Albums.list()
      .then(setAlbums)
      .catch(() => toast("Could not load albums", "error"))
      .finally(() => setLoading(false));
  }, [open, toast]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const choose = async (album) => {
    setBusy(true);
    try {
      await onChoose(album);
    } finally {
      setBusy(false);
    }
  };

  const createAndChoose = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    try {
      const album = await Albums.create(name, "");
      await onChoose(album);
    } catch (err) {
      toast(err?.response?.data?.error || "Could not create album", "error");
    } finally {
      setBusy(false);
    }
  };

  const list = albums.filter((a) => a.id !== excludeId);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={busy ? undefined : onClose}
        >
          <motion.div
            className="modal glass"
            initial={{ opacity: 0, y: 30, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 280, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <button className="modal-x chip" onClick={onClose} disabled={busy}>
              <IconClose width={18} height={18} />
            </button>
            <h2 className="modal-title">Add to album</h2>
            <p className="modal-desc">
              Add {count} selected item{count === 1 ? "" : "s"} to an album.
            </p>

            <form className="share-link-row" onSubmit={createAndChoose}>
              <input
                className="share-input"
                placeholder="New album name…"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={busy}
                maxLength={200}
              />
              <button className="btn btn-accent" type="submit" disabled={busy || !newName.trim()}>
                <IconPlus width={16} height={16} /> Create
              </button>
            </form>

            <div className="album-choose-list" style={{ marginTop: 16 }}>
              {loading ? (
                <div className="share-loading">
                  <div className="spin" />
                </div>
              ) : list.length === 0 ? (
                <div className="album-choose-empty">No other albums yet — create one above.</div>
              ) : (
                list.map((a) => (
                  <button
                    key={a.id}
                    className="album-choose-item"
                    onClick={() => choose(a)}
                    disabled={busy}
                  >
                    {a.coverThumbUrl ? (
                      <img className="album-choose-thumb" src={a.coverThumbUrl} alt="" />
                    ) : (
                      <span className="album-choose-thumb">
                        <IconAlbums width={20} height={20} />
                      </span>
                    )}
                    <span>
                      <div className="album-choose-name">{a.name}</div>
                      <div className="album-choose-sub">
                        {a.photoCount} item{a.photoCount === 1 ? "" : "s"}
                      </div>
                    </span>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
