import { X } from 'lucide-react';
import React, { useEffect, useId, useRef } from 'react';

export default function Modal({ title, children, onClose }) {
  const dialog = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element.open) element.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="modal-panel" aria-labelledby={titleId} onClose={onClose}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-2xl font-extrabold leading-tight tracking-[-0.03em]">{title}</h2>
        <button type="button" className="icon-button" aria-label="Close dialog" onClick={() => dialog.current.close()}><X size={16} aria-hidden="true" /></button>
      </div>
      {children}
    </dialog>
  );
}
