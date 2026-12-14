import React from "react";
import "./Popup.css";

// A question has no icon; the others say at a glance what kind of message it is.
const ICONS = {
  success: "M5 12.5l4.5 4.5L19 7.5",
  error: "M7 7l10 10M17 7L7 17",
  warning: "M12 7v6M12 17h.01",
  info: "M12 11v6M12 7h.01",
};
const focusBox = (el) => { if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); };

/**
 * Reusable Popup Component
 * 
 * @param {boolean} isOpen - Controls visibility
 * @param {function} onClose - Called when popup is closed
 * @param {string} title - Popup title
 * @param {string} message - Popup message
 * @param {string} type - "info" | "warning" | "error" | "success" | "confirm"
 * @param {function} onConfirm - Called when confirm button is clicked (for confirm type)
 * @param {string} confirmText - Text for confirm button (default: "OK")
 * @param {string} cancelText - Text for cancel button (default: "Cancel")
 * @param {boolean} showCancel - Show cancel button (default: true for confirm type)
 */
export default function Popup({
  isOpen,
  onClose,
  title = "Alert",
  message = "",
  type = "info",
  onConfirm,
  onCancel,
  confirmText,
  cancelText = "Cancel",
  showCancel = false,
  children,
}) {
  if (!isOpen) return null;

  const handleConfirm = () => {
    if (onConfirm) {
      onConfirm();
    }
    onClose();
  };

  const handleCancel = () => {
    if (onCancel) {
      onCancel();
    }
    onClose();
  };

  const handleOverlayClick = (e) => {
    if (e.target === e.currentTarget) {
      handleCancel();
    }
  };

  const asks = showCancel || type === "confirm";
  return (
    <div className="popup-overlay" onClick={handleOverlayClick}>
      {/* The box takes the focus, not the button: a scanner gun ends with Enter,
          which would otherwise confirm the question by itself. */}
      <div
        className={`popup-box popup-${type}`} role={asks ? "alertdialog" : "dialog"} aria-modal="true" aria-label={title}
        tabIndex={-1} ref={focusBox} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); handleCancel(); } }}
      >
        <div className="popup-header">
          {ICONS[type] && (
            <span className="popup-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[type]} /></svg>
            </span>
          )}
          <h3 className="popup-title">{title}</h3>
        </div>

        <div className="popup-body">
          {message && <p className="popup-message">{message}</p>}
          {children}
        </div>

        <div className="popup-actions">
          {asks && (
            <button type="button" className="popup-btn popup-btn-cancel" onClick={handleCancel}>
              {cancelText}
            </button>
          )}
          {confirmText && (
            <button type="button" className="popup-btn popup-btn-confirm" onClick={handleConfirm}>
              {confirmText}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Hook for using popup easily
 * Usage:
 * const { showPopup, PopupComponent } = usePopup();
 * showPopup({ title: "Error", message: "Something went wrong", type: "error" });
 */
export function usePopup() {
  const [popupState, setPopupState] = React.useState({
    isOpen: false,
    title: "",
    message: "",
    type: "info",
    onConfirm: null,
    onCancel: null,
    confirmText: "OK",
    cancelText: "",
    showCancel: false,
  });

  const showPopup = (options) => {
    setPopupState({
      isOpen: true,
      title: options.title || "Alert",
      message: options.message || "",
      type: options.type || "info",
      onConfirm: options.onConfirm || null,
      onCancel: options.onCancel || null,
      confirmText: options.confirmText || "OK",
      cancelText: options.cancelText || "Cancel",
      showCancel: options.showCancel || options.type === "confirm",
    });
  };

  const hidePopup = () => {
    setPopupState((prev) => ({ ...prev, isOpen: false }));
  };

  const PopupComponent = (
    <Popup
      isOpen={popupState.isOpen}
      onClose={hidePopup}
      title={popupState.title}
      message={popupState.message}
      type={popupState.type}
      onConfirm={popupState.onConfirm}
      onCancel={popupState.onCancel}
      confirmText={popupState.confirmText}
      cancelText={popupState.cancelText}
      showCancel={popupState.showCancel}
    />
  );

  return { showPopup, hidePopup, PopupComponent };
}