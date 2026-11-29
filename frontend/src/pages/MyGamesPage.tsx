import { useEffect, useState } from "react";
import { ApiError } from "../api/auth";
import { PAGE_SIZE, listPlatforms, type Page, type Platform } from "../api/catalog";
import {
  listMyGames,
  type GameStatus,
  type MyGamesQuery,
  type SortName,
  type UserGameItem,
} from "../api/tracker";
import { useProtected } from "../auth/useProtected";
import { Field } from "../components/Field";
import { GameArt } from "../components/GameArt";
import { Pager } from "../components/Pager";
import { Stars } from "../components/Stars";
import { Window } from "../components/Window";
import { PRIORITY_LABELS, STATUSES, STATUS_LABELS, yearText } from "../lib/format";

interface Props {
  navigate: (to: string) => void;
}

const SORTS: { value: SortName; label: string }[] = [
  { value: "updated", label: "Último cambio" },
  { value: "title", label: "Título" },
  { value: "rating", label: "Calificación" },
  { value: "priority", label: "Prioridad" },
];

/** Mi registro (H4, H5, H7): pestañas por estado, filtro por consola y orden. */
export function MyGamesPage({ navigate }: Props) {
  const { token, unauthorized } = useProtected(navigate);
  const [query, setQuery] = useState<MyGamesQuery>({
    status: "",
    platformId: "",
    sort: "updated",
    page: 1,
  });
  const [result, setResult] = useState<Page<UserGameItem> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [platformsFailed, setPlatformsFailed] = useState(false);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    listPlatforms(controller.signal)
      .then(setPlatforms)
      .catch(() => {
        if (!controller.signal.aborted) setPlatformsFailed(true);
      });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listMyGames(token, query, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setResult(page);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setLoading(false);
        setResult(null);
        if (unauthorized(caught)) return;
        setError(
          caught instanceof ApiError && caught.status === 0
            ? caught.message
            : "No se pudo cargar tu registro. Inténtalo de nuevo.",
        );
      });
    return () => controller.abort();
  }, [token, query, attempt, unauthorized]);

  if (!token) return null;

  function change(next: Partial<MyGamesQuery>) {
    setQuery((current) => ({ ...current, page: 1, ...next }));
  }

  const tabs: { value: GameStatus | ""; label: string }[] = [
    { value: "", label: "Todos" },
    ...STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
  ];

  return (
    <Window title="Mi registro" titleId="mine-title" level={1}>
      <div className="tabs" role="group" aria-label="Estado">
        {tabs.map((tab) => (
          <button
            key={tab.value || "all"}
            type="button"
            aria-pressed={query.status === tab.value}
            onClick={() => change({ status: tab.value })}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="panel">
        <div className="form-row panel-filters">
          <Field id="mine-platform" label="Consola">
            {(aria) => (
              <select
                {...aria}
                value={query.platformId}
                onChange={(event) => change({ platformId: event.target.value })}
              >
                <option value="">Todas</option>
                {platforms.map((platform) => (
                  <option key={platform.id} value={platform.id}>
                    {platform.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="mine-sort" label="Ordenar por">
            {(aria) => (
              <select
                {...aria}
                value={query.sort}
                onChange={(event) => change({ sort: event.target.value as SortName })}
              >
                {SORTS.map((sort) => (
                  <option key={sort.value} value={sort.value}>
                    {sort.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {platformsFailed && (
          <p className="field-hint" role="status">
            No se pudo cargar la lista de consolas; el filtro por consola no está disponible.
          </p>
        )}
        <div className="results" aria-live="polite">
          {loading && <p role="status">Cargando tu registro...</p>}
          {error && (
            <div role="alert" className="form-alert">
              <p>{error}</p>
              <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
                Reintentar
              </button>
            </div>
          )}
          {!loading && !error && result && result.items.length === 0 && (
            <p role="status" className="form-notice">
              No hay juegos aquí todavía. <a href="#/juegos">Busca un juego</a> y agrégalo a
              tu registro.
            </p>
          )}
          {!loading && result && result.items.length > 0 && (
            <>
              <ul className="game-list">
                {result.items.map((item) => (
                  <li key={item.id}>
                    <a className="row lift" href={`#/mi-registro/${item.id}`}>
                      <GameArt iconUrl={item.game.icon_url} />
                      <span className="row-main">
                        <b>{item.game.title}</b>
                        <small>
                          {item.game.platform.name} · {yearText(item.game.release_year)} ·{" "}
                          {STATUS_LABELS[item.status]}
                        </small>
                        <span className="row-meta">
                          <Stars value={item.rating} />
                          {item.priority !== null && (
                            <span className="tag">
                              Prioridad {PRIORITY_LABELS[item.priority]?.toLowerCase()}
                            </span>
                          )}
                          {item.has_notes && <span className="tag">Con nota</span>}
                        </span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
              <Pager
                page={result.page}
                size={result.size || PAGE_SIZE}
                total={result.total}
                onPage={(page) => setQuery((current) => ({ ...current, page }))}
              />
            </>
          )}
        </div>
      </div>
    </Window>
  );
}
