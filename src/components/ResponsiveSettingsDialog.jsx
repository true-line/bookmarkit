// Shared responsive dialog shell (#293, #400) for Options sub-dialogs:
// renders `Modal size="2xl"` on `lg+` viewports and a focus-trapped `.ui-sheet`
// on narrow viewports so mobile never stacks two modal dialogs.

import React, { useId, useRef } from "react";
import { Modal } from "../design-system/index.js";
import { useFocusTrap } from "../hooks/useFocusTrap.js";
import { useSidebarViewport } from "../hooks/useSidebarViewport.js";
import { BackIcon } from "./icons.jsx";

export default function ResponsiveSettingsDialog({
  title,
  subtitle = "",
  closeLabel,
  backLabel,
  onClose,
  footer,
  children,
  sheetClassName = "",
}) {
  const isDialogViewport = useSidebarViewport();
  const sheetRef = useRef(null);
  useFocusTrap(sheetRef, !isDialogViewport);
  const titleId = useId();

  if (!isDialogViewport) {
    return (
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`ui-sheet ${sheetClassName}`.trim()}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          onClose?.();
        }}
      >
        <header className="ui-sheet-bar">
          <button type="button" className="ui-icon-button" aria-label={backLabel} onClick={onClose}>
            <BackIcon />
          </button>
          <div className="ui-sheet-heading">
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p className="ui-sheet-subtitle">{subtitle}</p>}
          </div>
        </header>
        <main className="ui-sheet-body">{children}</main>
        {footer && <footer className="ui-sheet-footer">{footer}</footer>}
      </div>
    );
  }

  return (
    <Modal
      title={title}
      description={subtitle || undefined}
      closeLabel={closeLabel}
      onClose={onClose}
      size="2xl"
      footer={footer}
    >
      {children}
    </Modal>
  );
}
