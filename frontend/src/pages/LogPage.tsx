import { useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../api/auth";
import { PAGE_SIZE, type Page } from "../api/catalog";
import { listMyLog, type LogEntryItem, type LogKind, type LogQuery } from "../api/tracker";
import { useProtected } from "../auth/useProtected";
import { Field } from "../components/Field";
import { Pager } from "../components/Pager";
import { Window } from "../components/Window";
import { KINDS, KIND_LABELS, dayMonth, yearOf } from "../lib/format";

interface Props {
  navigate: (to: string) => void;
}

const INVALID_FILTERS =
  "Alguno de los filtros no es válido. Las fechas deben tener el formato AAAA-MM-DD.";

/** Mi historial (H6): diario en hoja rayada, de lo más reciente a lo más antiguo. */
export function LogPage({ navigate }: Props) {
  const { token, unauthorized } = useProtected(navigate);
  const [draft, setDraft] = useState({ from: "", to: "", kind: "" as LogKind | "" });
  const [query, setQuery] = useState<LogQuery>({ from: "", to: "", kind: "", page: 1 });
  const [result, setResult] = useState<Page<LogEntryItem> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listMyLog(token, query, controller.signal)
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
        if (caught instanceof ApiError && caught.status === 422) setError(INVALID_FILTERS);
        else if (caught instanceof ApiError && caught.status === 0) setError(caught.message);
        else setError("No se pudo cargar tu historial. Inténtalo de nuevo.");
      });
    return () => controller.abort();
  }, [token, query, attempt, unauthorized]);

  if (!token) return null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    // Un objeto nuevo siempre vuelve a pedir, aunque los filtros sean los mismos.
    setQuery({ ...draft, page: 1 });
  }

  return (
    <Window title="Mi historial" titleId="log-page-title" level={1}>
      <form className="form" onSubmit={onSubmit} role="search" aria-label="Filtrar historial">
        <div className="form-row">
          <Field id="log-from" label="Desde">
            {(aria) => (
              <input
                {...aria}
                type="date"
                value={draft.from}
                onChange={(event) => setDraft({ ...draft, from: event.target.value })}
              />
            )}
          </Field>
          <Field id="log-to" label="Hasta">
            {(aria) => (
              <input
                {...aria}
                type="date"
                value={draft.to}
                onChange={(event) => setDraft({ ...draft, to: event.target.value })}
              />
            )}
          </Field>
          <Field id="log-filter-kind" label="Tipo">
            {(aria) => (
              <select
                {...aria}
                value={draft.kind}
                onChange={(event) =>
                  setDraft({ ...draft, kind: event.target.value as LogKind | "" })
                }
              >
                <option value="">Todos</option>
                {KINDS.map((value) => (
                  <option key={value} value={value}>
                    {KIND_LABELS[value]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={loading}>
          Filtrar
        </button>
      </form>

      <div className="results" aria-live="polite">
        {loading && <p role="status">Cargando tu historial...</p>}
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
            No hay entradas en tu historial con estos filtros.
          </p>
        )}
        {!loading && result && result.items.length > 0 && (
          <>
            <div className="lined">
              <ul className="journal">
                {result.items.map((entry) => (
                  <li key={entry.id} className="entry">
                    <small className="entry-date">
                      <time dateTime={entry.entry_date}>{dayMonth(entry.entry_date)}</time>
                      <br />
                      {yearOf(entry.entry_date)}
                    </small>
                    <p>
                      {KIND_LABELS[entry.kind]}{" "}
                      <a href={`#/mi-registro/${entry.user_game_id}`}>
                        <b>{entry.game.title}</b>
                      </a>
                      <span className="entry-console"> · {entry.game.platform.name}</span>
                    </p>
                    {entry.note && <p className="hand">{entry.note}</p>}
                  </li>
                ))}
              </ul>
            </div>
            <Pager
              page={result.page}
              size={result.size || PAGE_SIZE}
              total={result.total}
              onPage={(page) => setQuery((current) => ({ ...current, page }))}
            />
          </>
        )}
      </div>
    </Window>
  );
}
