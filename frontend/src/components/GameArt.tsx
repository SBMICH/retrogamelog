import { useState } from "react";

/** Solo se dibujan imágenes con esquema https: (nada de javascript:, data: ni http:). */
function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

interface GameArtProps {
  /** Carátula del juego, si la hay. */
  coverUrl?: string | null;
  /** Icono del juego, si lo hay. */
  iconUrl: string | null;
  /** Texto alternativo de la carátula (solo si hay carátula). */
  coverAlt?: string;
}

/** Mando sencillo para los juegos sin icono. Decorativo. */
function Glyph() {
  return (
    <svg viewBox="0 0 24 24" className="sprite" aria-hidden="true" focusable="false">
      <rect x="2.5" y="7" width="19" height="10" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M7 10v4M5 12h4" stroke="currentColor" strokeWidth="1.8" fill="none" />
      <circle cx="16" cy="11" r="1.1" fill="currentColor" />
      <circle cx="18.5" cy="13" r="1.1" fill="currentColor" />
    </svg>
  );
}

/**
 * Toda carátula va dentro de un marco. Con carátula se respeta el arte; sin ella
 * se muestra el icono (o un mando) en el mismo marco, sobre `--hi`.
 */
export function GameArt({ coverUrl = null, iconUrl, coverAlt = "" }: GameArtProps) {
  const cover = safeUrl(coverUrl);
  const icon = safeUrl(iconUrl);
  // Direcciones que ya fallaron: una carátula rota cae al icono, y un icono roto al mando.
  const [failed, setFailed] = useState<string[]>([]);
  const fail = (url: string) => setFailed((current) => [...current, url]);

  if (cover && !failed.includes(cover)) {
    return (
      <span className="frame">
        <img
          src={cover}
          alt={coverAlt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => fail(cover)}
        />
      </span>
    );
  }
  return (
    <span className="frame icon" aria-hidden="true">
      <span>
        {icon && !failed.includes(icon) ? (
          <img
            src={icon}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => fail(icon)}
          />
        ) : (
          <Glyph />
        )}
      </span>
    </span>
  );
}
