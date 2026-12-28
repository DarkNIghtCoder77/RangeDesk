import { useEffect, useRef, type ReactNode } from "react";
import { X, Folder } from "lucide-react";
import { api } from "./api";
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="line">
        <h2>{title}</h2>
        <span className="spacer" />
        <button type="button" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Destination({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <div className="line">
        <input
          value={value}
          placeholder="Default folder"
          onChange={(e) => change(e.target.value)}
        />
        <button
          type="button"
          className="outline"
          aria-label={"Choose folder for " + label}
          onClick={async () => {
            const p = await api.pick();
            if (p) change(p);
          }}
        >
          <Folder />
        </button>
      </div>
    </label>
  );
}
