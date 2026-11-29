import { useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../api/auth";
import {
  PAGE_SIZE,
  listGenres,
  listPlatforms,
  searchGames,
  type Genre,
  type GameFilters,
  type GameListItem,
  type Page,
  type Platform,
} from "../api/catalog";
import { Field } from "../components/Field";
import { GameArt } from "../components/GameArt";
import { Pager } from "../components/Pager";
import { Window } from "../components/Window";
import { yearText } from "../lib/format";

const EMPTY: GameFilters = { q: "", platformId: "", genreId: "", year: "" };

const INVALID_FILTERS =
  "Alguno de los filtros no es válido. El año va de 1950 a 2100 y el título admite hasta 100 caracteres.";

/** Buscar juegos (H2): se busca al enviar el formulario, no en cada tecla. */
export function SearchPage() {
  const [draft, setDraft] = useState<GameFilters>(EMPTY);
  const [applied, setApplied] = useState<{ filters: GameFilters; page: number }>({
    filters: EMPTY,
    page: 1,
  });
  const [result, setResult] = useState<Page<GameListItem> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [listsFailed, setListsFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const failed = () => {
      if (!controller.signal.aborted) setListsFailed(true);
    };
    listPlatforms(controller.signal).then(setPlatforms).catch(failed);
    listGenres(controller.signal).then(setGenres).catch(failed);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    searchGames(applied.filters, applied.page, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setResult(page);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoading(false);
        if (caught instanceof ApiError && caught.status === 422) {
          setError(INVALID_FILTERS);
        } else if (caught instanceof ApiError && caught.status === 0) {
          setError(caught.message);
        } else {
          setError("No se pudo buscar. Inténtalo de nuevo.");
        }
      });
    return () => controller.abort();
  }, [applied, attempt]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    // Un objeto nuevo siempre vuelve a buscar, aunque los filtros sean los mismos.
    setApplied({ filters: draft, page: 1 });
  }

  function set<K extends keyof GameFilters>(key: K, value: GameFilters[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return (
    <Window title="Buscar juegos" titleId="search-title" level={1}>
      <form className="form search-form" onSubmit={onSubmit} role="search">
        <Field id="search-q" label="Título">
          {(aria) => (
            <input
              {...aria}
              type="search"
              name="q"
              maxLength={100}
              autoComplete="off"
              value={draft.q}
              onChange={(event) => set("q", event.target.value)}
            />
          )}
        </Field>
        <div className="form-row">
          <Field id="search-platform" label="Consola">
            {(aria) => (
              <select
                {...aria}
                value={draft.platformId}
                onChange={(event) => set("platformId", event.target.value)}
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
          <Field id="search-genre" label="Género">
            {(aria) => (
              <select
                {...aria}
                value={draft.genreId}
                onChange={(event) => set("genreId", event.target.value)}
              >
                <option value="">Todos</option>
                {genres.map((genre) => (
                  <option key={genre.id} value={genre.id}>
                    {genre.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="search-year" label="Año">
            {(aria) => (
              <input
                {...aria}
                type="number"
                inputMode="numeric"
                value={draft.year}
                onChange={(event) => set("year", event.target.value)}
              />
            )}
          </Field>
        </div>
        {listsFailed && (
          <p className="field-hint" role="status">
            No se pudieron cargar las listas de consolas y géneros; puedes buscar por título y
            año.
          </p>
        )}
        <p className="form-notice">
          El año y el género solo filtran juegos con detalles ya descargados (limitación de
          la v0.1): los detalles se descargan al abrir la ficha de un juego con sesión
          iniciada.
        </p>
        <button type="submit" className="btn btn-primary" disabled={loading}>
          Buscar
        </button>
      </form>

      <div className="results" aria-live="polite">
        {loading && <p role="status">Buscando...</p>}
        {error && (
          <div role="alert" className="form-alert">
            <p>{error}</p>
          </div>
        )}
        {!loading && !error && result && result.items.length === 0 && (
          <p role="status" className="form-notice">
            No hay juegos que coincidan con la búsqueda. Prueba con otro título o quita
            algún filtro.
          </p>
        )}
        {!loading && result && result.items.length > 0 && (
          <>
            <p className="mono results-count">
              {result.total} {result.total === 1 ? "juego" : "juegos"}
            </p>
            <ul className="game-list">
              {result.items.map((game) => (
                <li key={game.id}>
                  <a className="row lift" href={`#/juegos/${game.id}`}>
                    <GameArt iconUrl={game.icon_url} />
                    <span className="row-main">
                      <b>{game.title}</b>
                      <small>
                        {game.platform.name} · {yearText(game.release_year)}
                      </small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            <Pager
              page={result.page}
              size={result.size || PAGE_SIZE}
              total={result.total}
              onPage={(page) => setApplied((current) => ({ ...current, page }))}
            />
          </>
        )}
        {error && (
          <button
            type="button"
            className="btn"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Reintentar
          </button>
        )}
      </div>
    </Window>
  );
}
