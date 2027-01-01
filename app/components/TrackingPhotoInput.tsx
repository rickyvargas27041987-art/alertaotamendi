"use client";

import { useEffect, useRef, useState } from "react";
import { TRACKING_PHOTO_ACCEPT } from "@/lib/trackingForm.mjs";

type Props = {
  file: File | null;
  error: string;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  onRemove: () => void;
  onClearError: () => void;
  onPreview: (url: string) => void;
};

export default function TrackingPhotoInput({ file, error, disabled, onFiles, onRemove, onClearError, onPreview }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  const [failed, setFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return <section className="ops-wide min-w-0">
    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
      <span className="font-semibold text-slate-200">Foto de referencia <span className="font-normal text-slate-400">(opcional)</span></span>
      <span className="text-slate-400">Máx. 10 MB</span>
    </div>
    <div
      className={`tracking-photo-drop ${dragging ? "tracking-photo-dragging" : ""} ${file ? "tracking-photo-selected" : ""}`}
      onDragOver={event => {
        if (!Array.from(event.dataTransfer.types).includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? "none" : "copy";
        if (!disabled) setDragging(true);
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
      }}
      onDrop={event => {
        event.preventDefault();
        setDragging(false);
        if (!disabled && event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <input ref={input} type="file" accept={TRACKING_PHOTO_ACCEPT} disabled={disabled} className="hidden" aria-label="Seleccionar foto de referencia" onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (files.length) onFiles(files);
      }} />
      {file ? <>
        {preview && !failed ? <button type="button" disabled={disabled} className="tracking-photo-thumb" onClick={() => onPreview(preview)} aria-label="Ampliar vista previa de la foto">
          {/* Preserve the whole image; do not crop or re-encode evidence. */}
          <img src={preview} alt="Vista previa de referencia" onError={() => setFailed(true)} />
        </button> : <div className="tracking-photo-thumb flex items-center justify-center text-center text-xs text-slate-400">Sin vista previa</div>}
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-emerald-300" title={file.name}>✓ {file.name}</div>
          <div className="mt-1 text-[11px] text-slate-400">{file.size < 1024 * 1024 ? `${Math.ceil(file.size / 1024)} KB` : `${(file.size / (1024 * 1024)).toFixed(1)} MB`} · Lista para guardar</div>
          {failed && <p className="text-[11px] text-amber-300">El navegador no puede mostrar este formato. Podés reemplazarlo por JPG o PNG.</p>}
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" disabled={disabled} onClick={() => input.current?.click()} className="tracking-photo-action">Cambiar</button>
            <button type="button" disabled={disabled} onClick={onRemove} className="tracking-photo-action text-red-300">Quitar</button>
          </div>
        </div>
      </> : <>
        <div className="tracking-photo-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg></div>
        <div className="min-w-0 flex-1">
          <button type="button" disabled={disabled} onClick={() => input.current?.click()} className="text-left text-sm font-bold text-cyan-300 hover:text-cyan-100">Arrastrá una foto o elegí un archivo</button>
          <p className="mt-1 text-[11px] text-slate-400">También podés pegarla con <kbd className="rounded border border-slate-600 px-1 text-slate-200">Ctrl + V</kbd></p>
        </div>
      </>}
    </div>
    {error && <div className="mt-1 flex flex-wrap items-center justify-between gap-1"><p role="alert" className="text-xs font-semibold text-red-300">{error}</p><button type="button" onClick={onClearError} className="text-xs text-slate-300 underline">{file ? "Conservar la foto anterior" : "Continuar sin foto"}</button></div>}
  </section>;
}
