import type { ReactNode } from "react";

interface WindowProps {
  title: string;
  titleId?: string;
  /** 1 para la ventana principal de una pantalla (su único h1); 2 para las secundarias. */
  level?: 1 | 2;
  children: ReactNode;
  className?: string;
}

/** Ventana con barra de título. Los símbolos de la derecha son solo decoración. */
export function Window({
  title,
  titleId,
  level = 2,
  children,
  className,
}: WindowProps) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <section
      className={`window${className ? ` ${className}` : ""}`}
      aria-labelledby={titleId}
    >
      <div className="window-bar">
        {/* tabIndex -1: al cambiar de pantalla el foco se mueve aquí. */}
        <Heading
          id={titleId}
          className="window-title"
          tabIndex={level === 1 ? -1 : undefined}
        >
          {title}
        </Heading>
        {/* El cuadrado se dibuja con CSS: ningún subconjunto de IBM Plex Mono trae "□". */}
        <span className="window-symbols" aria-hidden="true">
          <span>_</span>
          <span className="window-box" />
          <span>×</span>
        </span>
      </div>
      <div className="window-body">{children}</div>
    </section>
  );
}
