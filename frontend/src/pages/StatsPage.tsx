import { useEffect, useState } from "react";
import { ApiError } from "../api/auth";
import { getStats, type CompletedGame, type Stats } from "../api/stats";
import { isValidId } from "../api/ids";
import { useProtected } from "../auth/useProtected";
import { GameArt } from "../components/GameArt";
import { StarRow } from "../components/Stars";
import { Window } from "../components/Window";
import { STATUSES, STATUS_LABELS, averageRatingView } from "../lib/format";

interface Props {
  navigate: (to: string) => void;
}

/** Barra simple: el ancho es la parte de `max`, en colores del tema. */
function Bar({ value, max }: { value: number; max: number }) {
  const percent = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <span className="bar" aria-hidden="true">
      <span className="bar-fill" style={{ width: `${percent}%` }} />
    </span>
  );
}

function AverageStars({ average }: { average: number | null }) {
  const view = averageRatingView(average);
  return (
    <span className="rating">
      <span
        className="stars5"
        role="img"
        aria-label={average === null ? view.text : `${view.text} estrellas`}
      >
        <span className="base">
          <StarRow />
        </span>
        <span className="fill" style={{ width: `${view.percent}%` }}>
          <StarRow />
        </span>
      </span>
      <span className="num" aria-hidden="true">
        {view.text}
      </span>
    </span>
  );
}

function CompletedItem({ item }: { item: CompletedGame }) {
  // Un id que no sea válido nunca se pone en un enlace: la ficha sale sin enlace.
  const linked = isValidId(item.user_game_id);
  const body = (
    <>
      <span className="year-art">
          <GameArt coverUrl={item.cover_url} iconUrl={item.game.icon_url} />
          {item.times >= 2 && (
            <span className="times">
              <span aria-hidden="true">{item.times}</span>
              <span className="sr-only">{`terminado ${item.times} veces`}</span>
            </span>
          )}
      </span>
      <span className="year-title">{item.game.title}</span>
    </>
  );
  return (
    <li>
      {linked ? (
        <a className="year-game lift" href={`#/mi-registro/${item.user_game_id}`}>
          {body}
        </a>
      ) : (
        <span className="year-game">{body}</span>
      )}
    </li>
  );
}

/** Mis estadísticas (H9): totales, consolas, calificación media y terminados por año. */
export function StatsPage({ navigate }: Props) {
  const { token, unauthorized } = useProtected(navigate);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setError(null);
    getStats(token, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setStats(loaded);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || unauthorized(caught)) return;
        setError(
          caught instanceof ApiError && caught.status === 0
            ? caught.message
            : "No se pudieron cargar tus estadísticas. Inténtalo de nuevo.",
        );
      });
    return () => controller.abort();
  }, [token, attempt, unauthorized]);

  if (!token) return null;

  if (!stats) {
    return (
      <Window title="Mis estadísticas" titleId="stats-title" level={1}>
        {error ? (
          <div role="alert" className="form-alert">
            <p>{error}</p>
            <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
              Reintentar
            </button>
          </div>
        ) : (
          <p role="status">Cargando tus estadísticas...</p>
        )}
      </Window>
    );
  }

  if (stats.total === 0) {
    return (
      <Window title="Mis estadísticas" titleId="stats-title" level={1}>
        <p role="status" className="form-notice">
          Aún no tienes juegos en tu registro, así que no hay números que mostrar.{" "}
          <a href="#/juegos">Busca un juego</a> y agrégalo para empezar.
        </p>
      </Window>
    );
  }

  const maxPlatform = Math.max(0, ...stats.by_platform.map((item) => item.count));
  // Del año más reciente al más antiguo, pase lo que pase con el orden de la respuesta.
  const years = [...stats.completed_by_year].sort((a, b) => b.year - a.year);

  return (
    <div className="stack-pages">
      <Window title="Mis estadísticas" titleId="stats-title" level={1}>
        <p>
          Tienes <b>{stats.total}</b> {stats.total === 1 ? "juego" : "juegos"} en tu registro.
        </p>
        <h2 className="section-title">Por estado</h2>
        <ul className="stat-list">
          {STATUSES.map((status) => (
            <li key={status}>
              <span className="stat-name">{STATUS_LABELS[status]}</span>
              <Bar value={stats.by_status[status]} max={stats.total} />
              <span className="stat-count mono">{stats.by_status[status]}</span>
            </li>
          ))}
        </ul>
      </Window>

      <Window title="Por consola" titleId="platforms-title">
        <ul className="stat-list">
          {stats.by_platform.map((item) => (
            <li key={item.platform.id}>
              <span className="stat-name">{item.platform.name}</span>
              <Bar value={item.count} max={maxPlatform} />
              <span className="stat-count mono">{item.count}</span>
            </li>
          ))}
        </ul>
      </Window>

      <Window title="Calificación media" titleId="average-title">
        <AverageStars average={stats.average_rating} />
        {stats.average_rating !== null && (
          <p className="field-hint">
            {`Sobre ${stats.rated_count} ${stats.rated_count === 1 ? "juego calificado" : "juegos calificados"}.`}
          </p>
        )}
      </Window>

      <Window title="Terminados por año" titleId="years-title">
        {years.length === 0 ? (
          <p className="form-notice">Todavía no terminaste ningún juego.</p>
        ) : (
          years.map((entry) => (
            <section key={entry.year} className="year" aria-labelledby={`year-${entry.year}`}>
              <div className="year-head">
                <h3 id={`year-${entry.year}`} className="section-title">
                  {entry.year}
                </h3>
                <span className="mono year-total">{`Total: ${entry.total}`}</span>
              </div>
              <ul className="year-games">
                {entry.games.map((item) => (
                  <CompletedItem key={item.user_game_id} item={item} />
                ))}
              </ul>
            </section>
          ))
        )}
      </Window>
    </div>
  );
}
