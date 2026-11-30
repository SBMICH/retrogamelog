import { useEffect, useRef, useState } from "react";
import { ApiError } from "../api/auth";
import { listPlatforms, type Platform } from "../api/catalog";
import { getSuggestion } from "../api/stats";
import type { UserGameItem } from "../api/tracker";
import { isValidId } from "../api/ids";
import { useProtected } from "../auth/useProtected";
import { Field } from "../components/Field";
import { GameArt } from "../components/GameArt";
import { Window } from "../components/Window";
import { PRIORITY_LABELS, yearText } from "../lib/format";

interface Props {
  navigate: (to: string) => void;
}

/** Sugerencia (H10): un juego al azar de mi Próximo, con filtro opcional por consola. */
export function SuggestionPage({ navigate }: Props) {
  const { token, unauthorized } = useProtected(navigate);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [platformsFailed, setPlatformsFailed] = useState(false);
  const [platformId, setPlatformId] = useState("");
  const [suggestion, setSuggestion] = useState<UserGameItem | null>(null);
  const [empty, setEmpty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Solo la petición más nueva se aplica; al salir de la pantalla se descartan todas.
  const latest = useRef(0);
  useEffect(
    () => () => {
      latest.current = -1;
    },
    [],
  );

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    listPlatforms(controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setPlatforms(loaded);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPlatformsFailed(true);
      });
    return () => controller.abort();
  }, [token]);

  if (!token) return null;

  const filtered = platformId !== "";
  const platformName = platforms.find((item) => String(item.id) === platformId)?.name;

  async function pick(again: boolean) {
    const mine = ++latest.current;
    setLoading(true);
    setError(null);
    if (!again) setSuggestion(null);
    try {
      const result = await getSuggestion(token!, filtered ? Number(platformId) : null);
      if (mine !== latest.current) return;
      setSuggestion(result);
      setEmpty(false);
    } catch (caught) {
      if (mine !== latest.current || unauthorized(caught)) return;
      setSuggestion(null);
      if (caught instanceof ApiError && caught.status === 404) {
        setEmpty(true);
      } else {
        setEmpty(false);
        setError(
          caught instanceof ApiError && caught.status === 0
            ? caught.message
            : "No se pudo pedir la sugerencia. Inténtalo de nuevo.",
        );
      }
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }

  function changeFilter(value: string) {
    latest.current += 1;
    setPlatformId(value);
    setSuggestion(null);
    setEmpty(false);
    setError(null);
    setLoading(false);
  }

  return (
    <Window title="¿Qué juego ahora?" titleId="suggest-title" level={1}>
      <p>Te propongo uno de los juegos que tienes en Próximo. Los de prioridad alta salen más seguido.</p>
      <div className="form">
        <Field id="suggest-platform" label="Consola (opcional)">
          {(aria) => (
            <select
              {...aria}
              value={platformId}
              onChange={(event) => changeFilter(event.target.value)}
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
        {platformsFailed && (
          <p className="field-hint" role="status">
            No se pudo cargar la lista de consolas; el filtro por consola no está disponible.
          </p>
        )}
        {!suggestion && (
          <button
            type="button"
            className="btn btn-primary"
            aria-disabled={loading || undefined}
            onClick={() => !loading && void pick(false)}
          >
            ¿Qué juego ahora?
          </button>
        )}
      </div>

      <div className="results" aria-live="polite">
        {loading && <p role="status">Buscando un juego...</p>}
        {error && (
          <div role="alert" className="form-alert">
            <p>{error}</p>
          </div>
        )}
        {empty && (
          <p role="status" className="form-notice">
            {filtered
              ? `No tienes juegos en Próximo${platformName ? ` de ${platformName}` : " de esa consola"}.`
              : "No tienes juegos en Próximo."}{" "}
            <a href="#/juegos">Buscar juegos</a> para agregar alguno.
          </p>
        )}
        {suggestion && (
          <div className="now suggestion">
            <GameArt iconUrl={suggestion.game.icon_url} />
            <div>
              <p className="game-name">
                {isValidId(suggestion.id) ? (
                  <a href={`#/mi-registro/${suggestion.id}`}>{suggestion.game.title}</a>
                ) : (
                  suggestion.game.title
                )}
              </p>
              <span className="label">
                {suggestion.game.platform.name} · {yearText(suggestion.game.release_year)}
              </span>
              {suggestion.priority !== null && (
                <p className="mono current-status">
                  Prioridad {PRIORITY_LABELS[suggestion.priority]?.toLowerCase()}
                </p>
              )}
              <div className="actions suggestion-actions">
                <button
                  type="button"
                  className="btn"
                  aria-disabled={loading || undefined}
                  onClick={() => !loading && void pick(true)}
                >
                  Pedir otro
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Window>
  );
}
