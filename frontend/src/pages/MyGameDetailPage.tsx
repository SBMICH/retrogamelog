import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../api/auth";
import {
  addLogEntry,
  deleteLogEntry,
  deleteMyGame,
  getMyGame,
  updateLogEntry,
  updateMyGame,
  type GameStatus,
  type LogEntry,
  type LogKind,
  type UserGameChanges,
  type UserGameDetail,
} from "../api/tracker";
import { useProtected } from "../auth/useProtected";
import { ConfirmAction } from "../components/ConfirmAction";
import { ErrorBox } from "../components/ErrorBox";
import { Field } from "../components/Field";
import { GameArt } from "../components/GameArt";
import { SetupsSection } from "../components/SetupsSection";
import { Stars } from "../components/Stars";
import { Window } from "../components/Window";
import { useEditFocus } from "../hooks/useEditFocus";
import { useMounted } from "../hooks/useMounted";
import { fieldMessages } from "../lib/errors";
import {
  KINDS,
  KIND_LABELS,
  PRIORITY_LABELS,
  STATUSES,
  STATUS_LABELS,
  shortDate,
  yearText,
} from "../lib/format";

interface Props {
  id: number;
  navigate: (to: string) => void;
}

/** Detalle de un juego de mi registro: estado, calificación, nota, prioridad e historial. */
export function MyGameDetailPage({ id, navigate }: Props) {
  const { token, unauthorized } = useProtected(navigate);
  const mounted = useMounted();
  const [detail, setDetail] = useState<UserGameDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [errors, setErrors] = useState<Record<string, unknown>>({});
  // Secciones guardándose a la vez (cada una cuenta aparte).
  const [saving, setSaving] = useState<Record<string, number>>({});
  const [refreshFailed, setRefreshFailed] = useState(false);
  // Cada petición que reemplaza el detalle toma un número; solo la más nueva se aplica.
  const latest = useRef(0);

  const [status, setStatus] = useState<GameStatus>("backlog");
  const [statusDate, setStatusDate] = useState("");
  const [noteDraft, setNoteDraft] = useState("");

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setDetail(null);
    setMissing(false);
    setLoadError(null);
    getMyGame(token, id, controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        setDetail(loaded);
        setStatus(loaded.status);
        setNoteDraft(loaded.notes ?? "");
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        if (unauthorized(caught)) return;
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 422)) {
          setMissing(true);
        } else {
          setLoadError(
            caught instanceof ApiError && caught.status === 0
              ? caught.message
              : "No se pudo cargar el juego. Inténtalo de nuevo.",
          );
        }
      });
    return () => controller.abort();
  }, [token, id, attempt, unauthorized]);

  if (!token) return null;

  const busy = (section: string) => (saving[section] ?? 0) > 0;

  /** Ejecuta una acción de una sección: marca ocupado, guarda su error y trata el 401. */
  async function run<T>(section: string, action: () => Promise<T>): Promise<T | undefined> {
    setSaving((current) => ({ ...current, [section]: (current[section] ?? 0) + 1 }));
    setErrors((current) => ({ ...current, [section]: null }));
    try {
      const result = await action();
      return mounted.current ? result : undefined;
    } catch (caught) {
      if (!mounted.current || unauthorized(caught)) return undefined;
      setErrors((current) => ({ ...current, [section]: caught }));
      return undefined;
    } finally {
      if (mounted.current) {
        setSaving((current) => ({ ...current, [section]: (current[section] ?? 1) - 1 }));
      }
    }
  }

  /**
   * Guarda cambios de una sección. Solo reinicia el borrador de esa sección, y una respuesta
   * vieja nunca pisa a una más nueva.
   */
  async function change(
    section: "status" | "rating" | "priority" | "notes",
    changes: UserGameChanges,
  ): Promise<boolean> {
    const mine = ++latest.current;
    const updated = await run(section, () => updateMyGame(token!, id, changes));
    if (!updated || mine !== latest.current) return false;
    setDetail(updated);
    if (section === "status") {
      setStatus(updated.status);
      setStatusDate("");
    } else if (section === "notes") {
      setNoteDraft(updated.notes ?? "");
    }
    return true;
  }

  /** Vuelve a pedir el detalle (la lista del historial) sin tocar ningún borrador. */
  async function refresh() {
    const mine = ++latest.current;
    try {
      const fresh = await getMyGame(token!, id);
      if (!mounted.current || mine !== latest.current) return;
      setDetail(fresh);
      setRefreshFailed(false);
    } catch (caught) {
      if (!mounted.current || unauthorized(caught)) return;
      setRefreshFailed(true);
    }
  }

  /**
   * Acción sobre el historial: si sale bien devuelve true (el formulario se cierra o se vacía)
   * aunque el refresco posterior falle; en ese caso se avisa aparte.
   */
  async function logAction(section: string, action: () => Promise<unknown>): Promise<boolean> {
    const done = await run(section, async () => {
      await action();
      return true;
    });
    if (!done) return false;
    await refresh();
    return true;
  }

  if (missing) {
    return (
      <Window title="Mi juego" titleId="mygame-title" level={1}>
        <p role="status">Este juego no está en tu registro.</p>
        <p>
          <a href="#/mi-registro">Volver a Mi registro</a>
        </p>
      </Window>
    );
  }

  if (!detail) {
    return (
      <Window title="Mi juego" titleId="mygame-title" level={1}>
        {loadError ? (
          <div role="alert" className="form-alert">
            <p>{loadError}</p>
            <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
              Reintentar
            </button>
          </div>
        ) : (
          <p role="status">Cargando el juego...</p>
        )}
      </Window>
    );
  }

  const { game } = detail;

  function onStatusSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy("status")) return;
    void change("status", {
      status,
      ...(statusDate ? { status_date: statusDate } : {}),
    });
  }

  return (
    <div className="stack-pages">
      <Window title="Mi juego" titleId="mygame-title" level={1}>
        <div className="now">
          <GameArt iconUrl={game.icon_url} />
          <div>
            <p className="game-name">
              <a href={`#/juegos/${game.id}`}>{game.title}</a>
            </p>
            <span className="label">
              {game.platform.name} · {yearText(game.release_year)}
            </span>
            <p className="mono current-status">Estado: {STATUS_LABELS[detail.status]}</p>
          </div>
        </div>
      </Window>

      <Window title="Estado del juego" titleId="state-title">
        <form className="form" onSubmit={onStatusSubmit}>
          <div className="form-row">
            <Field id="state-status" label="Estado">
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
              id="state-date"
              label="Fecha del cambio (opcional)"
              hint="Vacía es hoy."
              errors={fieldMessages(errors.status, "status_date")}
            >
              {(aria) => (
                <input
                  {...aria}
                  type="date"
                  value={statusDate}
                  onChange={(event) => setStatusDate(event.target.value)}
                />
              )}
            </Field>
          </div>
          <ErrorBox error={errors.status} shown={["status_date"]} />
          <button type="submit" className="btn btn-primary" aria-disabled={busy("status") || undefined}>
            Cambiar estado
          </button>
        </form>
      </Window>

      <Window title="Calificación y prioridad" titleId="rating-title">
        <div className="form">
          <div className="field">
            <span className="field-label">
              Calificación
            </span>
            <Stars
              value={detail.rating}
              disabled={busy("rating")}
              onChange={(next) => void change("rating", { rating: next })}
            />
            <ErrorBox error={errors.rating} />
          </div>
          <Field id="priority" label="Prioridad">
            {(aria) => (
              <select
                {...aria}
                value={detail.priority === null ? "" : String(detail.priority)}
                aria-disabled={busy("priority") || undefined}
                onChange={(event) =>
                  !busy("priority") &&
                  void change("priority", {
                    priority: event.target.value === "" ? null : Number(event.target.value),
                  })
                }
              >
                <option value="">Sin prioridad</option>
                {[1, 2, 3].map((value) => (
                  <option key={value} value={value}>
                    {PRIORITY_LABELS[value]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <ErrorBox error={errors.priority} />
        </div>
      </Window>

      <Window title="Nota privada" titleId="note-title">
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy("notes")) return;
            void change("notes", { notes: noteDraft });
          }}
        >
          <Field
            id="note"
            label="Tu nota (solo la ves tú)"
            errors={fieldMessages(errors.notes, "notes")}
          >
            {(aria) => (
              <textarea
                {...aria}
                className="hand-input"
                rows={5}
                autoComplete="off"
                value={noteDraft}
                onChange={(event) => setNoteDraft(event.target.value)}
              />
            )}
          </Field>
          <ErrorBox error={errors.notes} shown={["notes"]} />
          <div className="actions">
            <button type="submit" className="btn btn-primary" aria-disabled={busy("notes") || undefined}>
              Guardar nota
            </button>
            {detail.notes && (
              <button
                type="button"
                className="btn"
                aria-disabled={busy("notes") || undefined}
                onClick={() => !busy("notes") && void change("notes", { notes: null })}
              >
                Borrar nota
              </button>
            )}
          </div>
        </form>
      </Window>

      <Window title="Historial del juego" titleId="log-title">
        {refreshFailed && (
          <div role="alert" className="form-alert">
            <p>Guardado, pero no se pudo actualizar la lista.</p>
            <button type="button" className="btn" onClick={() => void refresh()}>
              Recargar la lista
            </button>
          </div>
        )}
        <ul className="log-list">
          {detail.log.length === 0 && <li className="form-notice">Todavía no hay entradas.</li>}
          {detail.log.map((entry) => (
            <LogRow
              key={entry.id}
              entry={entry}
              error={errors[`log-${entry.id}`]}
              busy={busy(`log-${entry.id}`)}
              onSave={(changes) =>
                logAction(`log-${entry.id}`, () => updateLogEntry(token, entry.id, changes))
              }
              onDelete={() =>
                logAction(`log-${entry.id}`, () => deleteLogEntry(token, entry.id)).then((done) => {
                  // La fila con el foco desaparece: el foco pasa al título de la ventana.
                  if (done) document.getElementById("log-title")?.focus();
                  return done;
                })
              }
            />
          ))}
        </ul>
        <AddLogForm
          error={errors.logAdd}
          busy={busy("logAdd")}
          onAdd={(data) => logAction("logAdd", () => addLogEntry(token, detail.id, data))}
        />
      </Window>

      <Window title="Cómo corrió" titleId="setups-title">
        <SetupsSection
          token={token}
          userGameId={detail.id}
          setups={detail.setups}
          errors={errors}
          busy={busy}
          act={logAction}
          clearError={(section) => setErrors((current) => ({ ...current, [section]: null }))}
          unauthorized={unauthorized}
        />
      </Window>

      <Window title="Quitar del registro" titleId="remove-title">
        <ErrorBox error={errors.remove} />
        <ConfirmAction
          label="Quitar de mi registro"
          question="¿Quitar este juego de tu registro? Se borran también su historial y sus configuraciones, y no se puede deshacer."
          confirmLabel="Sí, quitar"
          busy={busy("remove")}
          onConfirm={() => {
            void run("remove", async () => {
              await deleteMyGame(token, detail.id);
              return true;
            }).then((removed) => {
              if (removed && mounted.current) navigate("/mi-registro");
            });
          }}
        />
      </Window>
    </div>
  );
}

function LogRow({
  entry,
  error,
  busy,
  onSave,
  onDelete,
}: {
  entry: LogEntry;
  error: unknown;
  busy: boolean;
  onSave: (changes: { entry_date?: string; note?: string | null }) => Promise<boolean>;
  /** true si se borró; si falla, la fila sigue y el foco debe quedarse en ella. */
  onDelete: () => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const editButton = useEditFocus(editing, `edit-date-${entry.id}`);
  const row = useRef<HTMLLIElement>(null);
  const [date, setDate] = useState(entry.entry_date);
  const [note, setNote] = useState(entry.note ?? "");

  if (editing) {
    return (
      <li className="log-item">
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            void onSave({ entry_date: date, note: note === "" ? null : note }).then((ok) => {
              if (ok) setEditing(false);
            });
          }}
        >
          <Field
            id={`edit-date-${entry.id}`}
            label={`Fecha de la entrada ${KIND_LABELS[entry.kind].toLowerCase()}`}
            errors={fieldMessages(error, "entry_date")}
          >
            {(aria) => (
              <input
                {...aria}
                type="date"
                required
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            )}
          </Field>
          <Field
            id={`edit-note-${entry.id}`}
            label="Nota de la entrada"
            errors={fieldMessages(error, "note")}
          >
            {(aria) => (
              <textarea
                {...aria}
                className="hand-input"
                rows={3}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
          <ErrorBox error={error} shown={["entry_date", "note"]} />
          <div className="actions">
            <button type="submit" className="btn btn-primary" aria-disabled={busy || undefined}>
              Guardar cambios
            </button>
            <button type="button" className="btn" onClick={() => setEditing(false)}>
              Cancelar
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li ref={row} className="log-item">
      <p className="log-head">
        <b>{KIND_LABELS[entry.kind]}</b> <span className="mono">{shortDate(entry.entry_date)}</span>
      </p>
      {entry.note && <p className="hand">{entry.note}</p>}
      <ErrorBox error={error} />
      <div className="actions">
        <button
          ref={editButton}
          type="button"
          className="btn"
          onClick={() => {
            setDate(entry.entry_date);
            setNote(entry.note ?? "");
            setEditing(true);
          }}
        >
          Corregir
        </button>
        <ConfirmAction
          label="Borrar entrada"
          question="¿Borrar esta entrada del historial? No cambia el estado del juego."
          confirmLabel="Sí, borrar"
          busy={busy}
          onConfirm={() =>
            void onDelete().then((done) => {
              // Si falló, el botón de confirmar ya no existe: el foco vuelve a "Borrar entrada".
              // Solo el hijo directo: si el usuario reabrió la confirmación, no se le quita el foco.
              if (!done) {
                row.current
                  ?.querySelector<HTMLButtonElement>(":scope > .actions > button:last-child")
                  ?.focus();
              }
            })
          }
        />
      </div>
    </li>
  );
}

function AddLogForm({
  error,
  busy,
  onAdd,
}: {
  error: unknown;
  busy: boolean;
  onAdd: (data: { kind: LogKind; entry_date?: string; note?: string }) => Promise<boolean>;
}) {
  const [kind, setKind] = useState<LogKind>("note");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");

  return (
    <form
      className="form add-log"
      aria-labelledby="add-log-title"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        void onAdd({
          kind,
          ...(date ? { entry_date: date } : {}),
          ...(note ? { note } : {}),
        }).then((ok) => {
          if (ok) {
            setDate("");
            setNote("");
          }
        });
      }}
    >
      <h3 id="add-log-title" className="section-title">
        Agregar una entrada
      </h3>
      <div className="form-row">
        <Field id="log-kind" label="Tipo">
          {(aria) => (
            <select
              {...aria}
              value={kind}
              onChange={(event) => setKind(event.target.value as LogKind)}
            >
              {KINDS.map((value) => (
                <option key={value} value={value}>
                  {KIND_LABELS[value]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          id="log-date"
          label="Fecha (opcional)"
          hint="Vacía es hoy."
          errors={fieldMessages(error, "entry_date")}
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
      <Field id="log-note" label="Nota (opcional)" errors={fieldMessages(error, "note")}>
        {(aria) => (
          <textarea
            {...aria}
            className="hand-input"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>
      <ErrorBox error={error} shown={["entry_date", "note"]} />
      <button type="submit" className="btn btn-primary" aria-disabled={busy || undefined}>
        Agregar entrada
      </button>
    </form>
  );
}
