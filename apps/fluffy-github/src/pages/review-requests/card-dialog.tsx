import { IconButton } from "@yoophi/app-kit-react";
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/** The details of a card on the board. Closing it through the dialog gives the focus back to the card. */
export function CardDialog({ close, children }: { close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.focus(); // WebKit would pick the link to GitHub, which Enter opens.
  }, []);
  return (
    // The dialog has no padding, so a click on itself is one on the backdrop.
    <dialog ref={dialog} tabIndex={-1} className="card-dialog" aria-label="PR 상세" onClose={close} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      {children}
      <IconButton className="card-close" aria-label="닫기" title="닫기" onClick={() => dialog.current?.close()}><X size={16} /></IconButton>
    </dialog>
  );
}
