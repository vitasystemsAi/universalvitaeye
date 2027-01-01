'use client';

import { useEffect, useRef, type CSSProperties, type MouseEvent } from 'react';
import { PopupArt } from './PopupArt';
import { startEffect } from './popupEffects';
import { readableOn, type PopupContent } from './popupPresets';
import './loginPopup.css';

interface PosterProps {
  popup: PopupContent;
  image?: string | null;
  /** The label of the main button falls back to "Close". */
  onAction?: () => void;
  onClose?: () => void;
  /** The small preview beside the form: nothing in it can be focused or clicked. */
  preview?: boolean;
}

/** Words are animated whole, so joined Indian-language letters and emoji never break apart. */
function PosterTitle({ text, effect }: { text: string; effect: string }) {
  return (
    <h2 className={`lp-title lp-text-${effect}`} aria-label={text}>
      {text.split(/\s+/).filter(Boolean).map((word, i) => (
        <span key={`${i}-${word}`} aria-hidden="true" className={/\p{Extended_Pictographic}/u.test(word) ? 'lp-word lp-emoji' : 'lp-word'} style={{ '--lp-i': i } as CSSProperties}>
          {word}{' '}
        </span>
      ))}
    </h2>
  );
}

/** The whole popup scene: tinted backdrop, card and effect. */
export function PopupPoster({ popup, image, onAction, onClose, preview = false }: PosterProps) {
  const { design } = popup;
  const canvas = useRef<HTMLCanvasElement>(null);
  const poster = design.layout === 'poster' && Boolean(image);

  useEffect(() => (canvas.current ? startEffect(canvas.current, design.effect) : undefined), [design.effect]);

  const colors = {
    '--lp-from': design.from,
    '--lp-to': design.to,
    '--lp-accent': design.accent,
    '--lp-text': readableOn(design.from, design.to),
    '--lp-on-accent': readableOn(design.accent),
  } as CSSProperties;
  const closeOnBackdrop = (event: MouseEvent) => {
    if (event.target === event.currentTarget) onClose?.();
  };

  return (
    <div className={preview ? 'lp-stage lp-preview' : 'lp-stage'} style={colors} onClick={closeOnBackdrop} inert={preview}>
      <div key={`${design.entrance}-${design.textEffect}-${popup.template}`} className={`lp-card lp-in-${design.entrance}${poster ? ' lp-poster' : ''}`}>
        <button type="button" className="lp-close" onClick={onClose} aria-label="Close message">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6 L18 18 M18 6 L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
        <div className="lp-scroll">
          {image ? (
            <div className={`lp-image lp-image-${design.imageEffect}`}>
              <img src={image} alt={poster ? popup.title : ''} />
            </div>
          ) : (
            <div className={`lp-art lp-image-${design.imageEffect}`}>
              <PopupArt name={design.art} />
            </div>
          )}
          <div className="lp-body">
            {!poster && <PosterTitle text={popup.title} effect={design.textEffect} />}
            {!poster && popup.message && <p className="lp-message">{popup.message}</p>}
            <button type="button" className="lp-button" data-main onClick={onAction ?? onClose}>
              {popup.buttonLabel || 'Close'}
            </button>
          </div>
        </div>
      </div>
      <canvas ref={canvas} className="lp-effect" aria-hidden="true" />
    </div>
  );
}

/** The same scene over the whole screen. The browser's own dialog keeps focus inside and handles Escape. */
export function PopupDialog({ popup, image, onAction, onClose }: Omit<PosterProps, 'preview' | 'onClose'> & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return undefined;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    el.showModal();
    el.querySelector<HTMLButtonElement>('[data-main]')?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      el.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="lp-dialog"
      aria-label={popup.title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <PopupPoster popup={popup} image={image} onAction={onAction} onClose={onClose} />
    </dialog>
  );
}
