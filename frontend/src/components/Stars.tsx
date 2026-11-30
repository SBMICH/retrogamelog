import { ratingText } from "../lib/format";

interface StarsProps {
  /** Calificación de 1 a 10 (cada punto es media estrella), o null. */
  value: number | null;
  /** Si se da, las estrellas se pueden pulsar. Pulsar la calificación actual la borra. */
  onChange?: (next: number | null) => void;
  disabled?: boolean;
}

const STAR_PATH = "M12 3.2l2.6 5.5 6 .7-4.4 4.2 1.2 6L12 16.6l-5.4 3 1.2-6L3.4 9.4l6-.7z";

/** Las cinco estrellas dibujadas (la base y el relleno usan la misma fila). */
export function StarRow() {
  return (
    <>
      {[0, 1, 2, 3, 4].map((n) => (
        <svg key={n} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d={STAR_PATH} />
        </svg>
      ))}
    </>
  );
}

function halfLabel(point: number): string {
  const stars = String(point / 2).replace(".", ",");
  return `Calificar con ${stars} ${point === 2 ? "estrella" : "estrellas"}`;
}

/** Cinco estrellas con medias estrellas y la cifra al lado ("4,5 de 5" o "Sin calificar"). */
export function Stars({ value, onChange, disabled = false }: StarsProps) {
  const text = ratingText(value);
  const spoken = value === null ? "Sin calificar" : `${text} estrellas`;
  const width = `${(value ?? 0) * 10}%`;

  const drawing = (
    <>
      <span className="base">
        <StarRow />
      </span>
      <span className="fill" style={{ width }}>
        <StarRow />
      </span>
    </>
  );

  if (!onChange) {
    return (
      <span className="rating">
        <span className="stars5" role="img" aria-label={spoken}>
          {drawing}
        </span>
        <span className="num" aria-hidden="true">
          {text}
        </span>
      </span>
    );
  }

  return (
    <div className="rating" role="group" aria-label="Calificación">
      <span className="stars5">
        {drawing}
        <span className="hit">
          {Array.from({ length: 10 }, (_, index) => {
            const point = index + 1;
            return (
              <button
                key={point}
                type="button"
                aria-label={halfLabel(point)}
                aria-pressed={value === point}
                aria-disabled={disabled || undefined}
                onClick={() => {
                  // Sin "disabled": así el foco se queda en la estrella pulsada mientras se guarda.
                  if (!disabled) onChange(value === point ? null : point);
                }}
              />
            );
          })}
        </span>
      </span>
      <span className="num">{text}</span>
      <span className="sr-only" role="status">
        {`Calificación actual: ${spoken}`}
      </span>
    </div>
  );
}
