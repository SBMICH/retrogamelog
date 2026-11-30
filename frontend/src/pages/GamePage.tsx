import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../api/auth";
import { fetchGameDetails, getGame, type Game } from "../api/catalog";
import { addMyGame, type GameStatus } from "../api/tracker";
import { useAuth } from "../auth/AuthContext";
import { Field } from "../components/Field";
import { GameArt } from "../components/GameArt";
import { Window } from "../components/Window";
import { useMounted } from "../hooks/useMounted";
import { fieldMessages, generalMessage } from "../lib/errors";
import { STATUSES, STATUS_LABELS, yearText } from "../lib/format";

interface Props {
  id: number;
  navigate: (to: string) => void;
}

interface DetailsNotice {
  message: string;
  canRetry: boolean;
}

function detailsNotice(error: unknown): DetailsNotice {
  if (error instanceof ApiError) {
    if (error.status === 409) {
      return {
        message: "Otra descarga de este juego está en curso. Inténtalo de nuevo en unos segundos.",
        canRetry: true,
      };
    }
    if (error.status === 429) {
      const minutes =
        error.retryAfter === null ? null : Math.max(1, Math.ceil(error.retryAfter / 60));
      return {
        message:
          minutes === null
            ? "Pediste demasiadas descargas de detalles. Inténtalo más tarde."
            : `Pediste demasiadas descargas de detalles. Espera ${minutes} ${
                minutes === 1 ? "minuto" : "minutos"
              } para volver a intentarlo.`,
        canRetry: false,
      };
    }
    if (error.status === 502 || error.status === 503) {
      return {
        message:
          "No se pudieron descargar los detalles de este juego ahora mismo. La ficha queda como está; inténtalo más tarde.",
        canRetry: false,
      };
    }
    if (error.status === 0) return { message: error.message, canRetry: true };
  }
  return {
    message: "No se pudieron descargar los detalles de este juego.",
    canRetry: true,
  };
}

/** Ficha del juego (H3), dibujada como la pantalla verde de la consola. */
export function GamePage({ id, navigate }: Props) {
  const { token, expireSession } = useAuth();
  const mounted = useMounted();
  const [game, setGame] = useState<Game | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<DetailsNotice | null>(null);
  // La descarga de detalles se pide una sola vez por juego (los reintentos son a mano).
  const requestedFor = useRef<number | null>(null);
  const currentId = useRef(id);
  // Se actualiza al renderizar a propósito: los efectos y las respuestas tardías leen siempre el id actual.
  // eslint-disable-next-line react-hooks/refs
  currentId.current = id;

  useEffect(() => {
    const controller = new AbortController();
    setGame(null);
    setMissing(false);
    setLoadError(null);
    setNotice(null);
    getGame(id, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setGame(loaded);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        // 422: un identificador fuera de rango tampoco es un juego.
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 422)) {
          setMissing(true);
        } else {
          setLoadError(
            caught instanceof ApiError && caught.status === 0
              ? caught.message
              : "No se pudo cargar la ficha. Inténtalo de nuevo.",
          );
        }
      });
    return () => controller.abort();
  }, [id, attempt]);

  const requestDetails = useCallback(
    (gameId: number, sessionToken: string) => {
      setDownloading(true);
      setNotice(null);
      fetchGameDetails(sessionToken, gameId)
        .then((updated) => {
          if (!mounted.current || currentId.current !== gameId) return;
          setGame(updated);
          setDownloading(false);
        })
        .catch((caught: unknown) => {
          if (!mounted.current || currentId.current !== gameId) return;
          setDownloading(false);
          if (caught instanceof ApiError && caught.status === 401) {
            // La ficha es pública: se queda, pero la sesión ya no vale.
            expireSession();
            return;
          }
          setNotice(detailsNotice(caught));
        });
    },
    [mounted, expireSession],
  );

  useEffect(() => {
    if (!game || !token || game.has_details) return;
    if (requestedFor.current === game.id) return;
    requestedFor.current = game.id;
    requestDetails(game.id, token);
  }, [game, token, requestDetails]);

  if (missing) {
    return (
      <Window title="Ficha del juego" titleId="game-title" level={1}>
        <p role="status">Este juego no existe.</p>
        <p>
          <a href="#/juegos">Volver a la búsqueda de juegos</a>
        </p>
      </Window>
    );
  }

  return (
    <Window title="Ficha del juego" titleId="game-title" level={1}>
      {loadError && (
        <div role="alert" className="form-alert">
          <p>{loadError}</p>
          <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
            Reintentar
          </button>
        </div>
      )}
      {!game && !loadError && <p role="status">Cargando la ficha...</p>}
      {game && (
        <>
          <div className="lcd">
            <div className="now">
              <GameArt
                coverUrl={game.cover_url}
                iconUrl={game.icon_url}
                coverAlt={`Carátula de ${game.title}`}
              />
              <div>
                <h2 className="lcd-title">{game.title}</h2>
                <span className="label">
                  {game.platform.name} · {yearText(game.release_year)}
                </span>
              </div>
            </div>
            {game.developer && (
              <p className="lcd-line">
                <span className="label">Desarrollador</span>
                <br />
                {game.developer}
              </p>
            )}
            {game.genres.length > 0 && (
              <ul className="chips" aria-label="Géneros">
                {game.genres.map((genre) => (
                  <li key={genre.id} className="chip">
                    {genre.name}
                  </li>
                ))}
              </ul>
            )}
            {!game.has_details && !token && (
              <p className="lcd-line">
                Esta ficha todavía no tiene carátula, género, año ni desarrollador.{" "}
                <a href="#/entrar">Inicia sesión</a> para ver más datos.
              </p>
            )}
            {downloading && (
              <p className="lcd-line" role="status">
                Descargando más datos del juego...
              </p>
            )}
            {notice && (
              <div className="lcd-alert" role="alert">
                <p>{notice.message}</p>
                {notice.canRetry && token && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => requestDetails(game.id, token)}
                  >
                    Reintentar
                  </button>
                )}
              </div>
            )}
          </div>
          {token ? (
            <AddToLog game={game} token={token} navigate={navigate} />
          ) : (
            <p className="form-notice">
              <a href="#/entrar">Inicia sesión</a> para agregar este juego a tu registro.
            </p>
          )}
        </>
      )}
    </Window>
  );
}

function AddToLog({
  game,
  token,
  navigate,
}: {
  game: Game;
  token: string;
  navigate: (to: string) => void;
}) {
  const { expireSession } = useAuth();
  const mounted = useMounted();
  const [status, setStatus] = useState<GameStatus>("backlog");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    addMyGame(token, {
      game_id: game.id,
      status,
      ...(date ? { status_date: date } : {}),
    })
      .then((created) => {
        if (mounted.current) navigate(`/mi-registro/${created.id}`);
      })
      .catch((caught: unknown) => {
        if (!mounted.current) return;
        setBusy(false);
        if (caught instanceof ApiError && caught.status === 401) {
          expireSession();
          navigate("/entrar");
          return;
        }
        setError(caught);
      });
  }

  const alreadyThere = error instanceof ApiError && error.status === 409;
  const gone = error instanceof ApiError && error.status === 404;
  const dateErrors = fieldMessages(error, "status_date");
  const general =
    alreadyThere || gone ? null : error ? generalMessage(error, "status_date") : null;

  return (
    <form className="form add-form" onSubmit={onSubmit} aria-labelledby="add-title">
      <h2 id="add-title" className="section-title">
        Agregar a mi registro
      </h2>
      <div className="form-row">
        <Field id="add-status" label="Estado">
          {(aria) => (
            <select
              {...aria}
              value={status}
              onChange={(event) => setStatus(event.target.value as GameStatus)}
            >
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          id="add-date"
          label="Fecha (opcional)"
          hint="Cuándo lo empezaste, lo terminaste o lo dejaste. Vacía es hoy."
          errors={dateErrors}
        >
          {(aria) => (
            <input
              {...aria}
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          )}
        </Field>
      </div>
      {alreadyThere && (
        <div role="alert" className="form-alert">
          <p>
            Este juego ya está en tu registro. <a href="#/mi-registro">Ir a Mi registro</a>
          </p>
        </div>
      )}
      {gone && (
        <div role="alert" className="form-alert">
          <p>Este juego ya no existe.</p>
        </div>
      )}
      {general && (
        <div role="alert" className="form-alert">
          <p>{general}</p>
        </div>
      )}
      <button type="submit" className="btn btn-primary" disabled={busy}>
        Agregar a mi registro
      </button>
    </form>
  );
}
