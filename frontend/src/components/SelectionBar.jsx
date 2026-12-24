import { useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { IconClose, IconCheck } from "./icons.jsx";
import "./selection.css";

// Floating action bar shown while one or more photos are selected. Rendered in a
// portal so `position: fixed` isn't trapped by the page's transformed motion.div.
// Page-specific bulk actions are passed as children (use `.sel-action` buttons).
// Escape clears the selection unless `escapeDisabled` (e.g. a dialog is open).
export default function SelectionBar({
  count,
  allSelected,
  onSelectAll,
  onClear,
  busy = false,
  escapeDisabled = false,
  children,
}) {
  const open = count > 0;

  useEffect(() => {
    if (!open || escapeDisabled) return;
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onClear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, escapeDisabled, busy, onClear]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="selection-bar glass"
          initial={{ opacity: 0, y: 40, x: "-50%" }}
          animate={{ opacity: 1, y: 0, x: "-50%" }}
          exit={{ opacity: 0, y: 40, x: "-50%" }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          role="toolbar"
          aria-label="Selection actions"
        >
          <button
            className="sel-action sel-close"
            title="Cancel selection (Esc)"
            onClick={onClear}
            disabled={busy}
          >
            <IconClose width={18} height={18} />
          </button>
          <span className="sel-count">
            <strong>{count}</strong> selected
          </span>
          {onSelectAll && !allSelected && (
            <button className="sel-action sel-text" onClick={onSelectAll} disabled={busy}>
              <IconCheck width={16} height={16} />
              <span>Select all</span>
            </button>
          )}
          <span className="sel-divider" />
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
