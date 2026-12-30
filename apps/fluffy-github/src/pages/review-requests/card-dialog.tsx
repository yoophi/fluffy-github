import { IconButton } from "@yoophi/app-kit-react";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** The details of a card, over the board only: `showModal` would block the chat too. */
export function CardDialog({ close, children }: { close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    dialog.current?.focus();
    // Back to the card, unless the user is typing in the chat.
    return () => { if (document.activeElement === document.body) opener?.focus(); };
  }, [opener]);
  return (
    <div className="card-backdrop" onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <dialog open ref={dialog} tabIndex={-1} className="card-dialog" aria-label="PR 상세" onKeyDown={event => { if (event.key === "Escape") close(); }}>
        {children}
        <IconButton className="card-close" aria-label="닫기" title="닫기" onClick={close}><X size={16} /></IconButton>
      </dialog>
    </div>
  );
}
