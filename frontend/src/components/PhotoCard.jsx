import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  IconHeart,
  IconDownload,
  IconShare,
  IconTrash,
  IconPlay,
  IconCover,
  IconCheck,
} from "./icons.jsx";
import "./selection.css";

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE = 10; // px of drift allowed before the press counts as a scroll/drag

export default function PhotoCard({
  photo,
  onOpen,
  onToggleFavorite,
  onShare,
  onDelete,
  deleteLabel = "Delete",
  deleteIcon: DeleteIcon = IconTrash,
  isCover = false,
  onSetCover,
  readOnly,
  // Selection: long-press calls onLongPress; while selectionMode is on, a
  // plain click calls onToggleSelect instead of opening the lightbox.
  selectionMode = false,
  selected = false,
  onLongPress,
  onToggleSelect,
}) {
  const [pressing, setPressing] = useState(false);
  const timerRef = useRef(null);
  const startRef = useRef(null);
  const firedRef = useRef(false); // long-press fired → swallow the click that follows

  const cancelPress = () => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    startRef.current = null;
    setPressing(false);
  };
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const onPointerDown = (e) => {
    firedRef.current = false;
    if (!onLongPress || e.button !== 0) return;
    if (e.target.closest(".chip")) return; // pressing an action button
    startRef.current = { x: e.clientX, y: e.clientY };
    setPressing(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      firedRef.current = true;
      setPressing(false);
      navigator.vibrate?.(25);
      onLongPress(photo);
    }, LONG_PRESS_MS);
  };

  const onPointerMove = (e) => {
    const s = startRef.current;
    if (!s || !timerRef.current) return;
    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE) cancelPress();
  };

  const onClick = () => {
    if (firedRef.current) {
      firedRef.current = false;
      return;
    }
    if (selectionMode) onToggleSelect?.(photo);
    else onOpen?.();
  };

  // Suppress the browser's long-press menu (Android) while a press is armed or
  // has just fired; a normal right-click still gets the native menu.
  const onContextMenu = (e) => {
    if (timerRef.current || firedRef.current || selectionMode) e.preventDefault();
  };

  const cls = [
    "photo-card",
    selectionMode && "selecting",
    selected && "selected",
    pressing && "pressing",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <motion.figure
      className={cls}
      whileHover={selectionMode ? undefined : { y: -6 }}
      transition={{ type: "spring", stiffness: 300, damping: 24 }}
    >
      <div
        className="photo-frame"
        onClick={onClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={onContextMenu}
        aria-pressed={selectionMode ? selected : undefined}
      >
        <img
          src={photo.thumbUrl}
          alt={photo.originalName}
          loading="lazy"
          decoding="async"
          draggable={false}
        />
        {selectionMode && (
          <span className="select-check" aria-hidden="true">
            <IconCheck width={15} height={15} strokeWidth={3} />
          </span>
        )}
        {photo.kind === "video" && (
          <span className="play-badge">
            <IconPlay width={22} height={22} />
          </span>
        )}
        <div className="photo-overlay">
          <div className="photo-actions">
            {!readOnly && (
              <button
                className={`chip ${photo.isFavorite ? "chip-fav" : ""}`}
                title="Favorite"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite?.(photo);
                }}
              >
                <IconHeart
                  width={17}
                  height={17}
                  fill={photo.isFavorite ? "currentColor" : "none"}
                />
              </button>
            )}
            <a
              className="chip"
              title="Download"
              href={photo.downloadUrl}
              onClick={(e) => e.stopPropagation()}
            >
              <IconDownload width={17} height={17} />
            </a>
            {!readOnly && (
              <button
                className="chip"
                title="Share"
                onClick={(e) => {
                  e.stopPropagation();
                  onShare?.(photo);
                }}
              >
                <IconShare width={17} height={17} />
              </button>
            )}
            {!readOnly && onSetCover && !isCover && (
              <button
                className="chip"
                title="Set as album cover"
                onClick={(e) => {
                  e.stopPropagation();
                  onSetCover(photo);
                }}
              >
                <IconCover width={17} height={17} />
              </button>
            )}
            {!readOnly && onDelete && (
              <button
                className="chip chip-danger"
                title={deleteLabel}
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(photo);
                }}
              >
                <DeleteIcon width={17} height={17} />
              </button>
            )}
          </div>
          <figcaption className="photo-name">{photo.originalName}</figcaption>
        </div>
        {photo.isFavorite && (
          <span className="fav-badge">
            <IconHeart width={13} height={13} fill="currentColor" />
          </span>
        )}
        {isCover && (
          <span className={`cover-badge ${photo.isFavorite ? "cover-badge-shift" : ""}`}>
            <IconCover width={13} height={13} />
            Cover
          </span>
        )}
      </div>
    </motion.figure>
  );
}
