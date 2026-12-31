"use client";

import { useEffect, useState } from "react";
import { shareOrSaveImage } from "@/lib/browser";
import { renderTranslatedPhoto } from "@/lib/overlay";
import type { TextBlock } from "@/lib/types";

export function TranslatedPhoto({ photo, blocks }: { photo: string; blocks: TextBlock[] }) {
  const [translated, setTranslated] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setTranslated("");
    setShowOriginal(false);
    setProblem("");
    if (!blocks.length) return;
    renderTranslatedPhoto(photo, blocks)
      .then((url) => {
        if (!cancelled) setTranslated(url);
      })
      .catch((error: unknown) => {
        if (!cancelled) setProblem(error instanceof Error ? error.message : "Non riesco a disegnare la traduzione sulla foto.");
      });
    return () => {
      cancelled = true;
    };
  }, [photo, blocks]);

  const shown = showOriginal || !translated ? photo : translated;

  return (
    <div className="stack">
      <button className="stage stage-button" type="button" onClick={() => setZoom(true)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={shown} alt={showOriginal || !translated ? "Foto originale" : "Foto con il testo tradotto in italiano"} />
      </button>
      <div className="row">
        <button className="btn secondary" type="button" onClick={() => setShowOriginal((value) => !value)} disabled={!translated}>
          {showOriginal ? "Vedi la traduzione" : "Vedi l’originale"}
        </button>
        <button
          className="btn"
          type="button"
          disabled={!translated || saving}
          onClick={() => {
            setSaving(true);
            void shareOrSaveImage(translated)
              .catch(() => setProblem("Non riesco a salvare la foto. Tieni premuto sull’immagine e scegli Salva in Foto."))
              .finally(() => setSaving(false));
          }}
        >
          Salva o condividi
        </button>
      </div>
      <p className="small muted">
        {translated
          ? "Tocca la foto per ingrandirla. Tieni premuto per salvarla in Foto. I prezzi restano quelli originali."
          : blocks.length
            ? "Sto scrivendo la traduzione sulla foto…"
            : "Non ho trovato riquadri di testo da ridisegnare. Sotto restano la traduzione e i piatti."}
      </p>
      {problem && <p className="small">{problem}</p>}
      {zoom && (
        <div className="photo-zoom" role="dialog" aria-modal="true" aria-label="Foto ingrandita">
          <button className="btn secondary photo-zoom-close" type="button" onClick={() => setZoom(false)}>
            Chiudi
          </button>
          <div className="photo-zoom-scroll">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shown} alt={showOriginal || !translated ? "Foto originale ingrandita" : "Foto tradotta ingrandita"} />
          </div>
        </div>
      )}
    </div>
  );
}
