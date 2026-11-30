import { useEffect, useState } from "react";
import { ApiError } from "../api/auth";
import {
  createSetup,
  deleteSetup,
  listEmulators,
  listMyDevices,
  updateSetup,
  type Device,
  type Emulator,
  type Performance,
  type Setup,
} from "../api/devices";
import { useEditFocus } from "../hooks/useEditFocus";
import { fieldMessages } from "../lib/errors";
import { PERFORMANCES, PERFORMANCE_LABELS, deviceLabel } from "../lib/format";
import { ConfirmAction } from "./ConfirmAction";
import { ErrorBox } from "./ErrorBox";
import { Field } from "./Field";

interface SectionProps {
  token: string;
  userGameId: number;
  setups: Setup[];
  errors: Record<string, unknown>;
  busy: (section: string) => boolean;
  /** Ejecuta una acción de una sección y refresca el detalle; true si salió bien. */
  act: (section: string, action: () => Promise<unknown>) => Promise<boolean>;
  /** Quita el error de una sección (al cancelar su edición). */
  clearError: (section: string) => void;
  unauthorized: (error: unknown) => boolean;
}

interface Values {
  deviceId: string;
  emulatorId: string;
  performance: Performance;
  comment: string;
}

/** Sección "Cómo corrió" del detalle de mi juego: configuraciones con su rendimiento (H8). */
export function SetupsSection({
  token,
  userGameId,
  setups,
  errors,
  busy,
  act,
  clearError,
  unauthorized,
}: SectionProps) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [emulators, setEmulators] = useState<Emulator[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(null);
    Promise.all([listMyDevices(token, controller.signal), listEmulators(controller.signal)])
      .then(([mine, available]) => {
        if (controller.signal.aborted) return;
        setDevices(mine);
        setEmulators(available);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || unauthorized(caught)) return;
        setLoadError(
          caught instanceof ApiError && caught.status === 0
            ? caught.message
            : "No se pudieron cargar tus dispositivos y emuladores. Inténtalo de nuevo.",
        );
      });
    return () => controller.abort();
  }, [token, attempt, unauthorized]);

  return (
    <>
      {setups.length === 0 ? (
        <p className="form-notice" role="status">
          Todavía no anotaste cómo corrió este juego.
        </p>
      ) : (
        <ul className="log-list" aria-label="Configuraciones">
          {setups.map((setup) => (
            <SetupRow
              key={setup.id}
              setup={setup}
              canEdit={devices !== null && devices.length > 0}
              devices={devices ?? []}
              emulators={emulators}
              error={errors[`setup-${setup.id}`]}
              busy={busy(`setup-${setup.id}`)}
              onSave={(values) =>
                act(`setup-${setup.id}`, () => updateSetup(token, setup.id, toChanges(values)))
              }
              onCancel={() => clearError(`setup-${setup.id}`)}
              onDelete={() =>
                void act(`setup-${setup.id}`, async () => {
                  try {
                    await deleteSetup(token, setup.id);
                  } catch (caught) {
                    // Ya no existe (404): igual que borrada, el refresco la quita de la lista.
                    if (!(caught instanceof ApiError && caught.status === 404)) throw caught;
                  }
                }).then((done) => {
                  // La fila con el foco desaparece: el foco pasa al título de la sección.
                  if (done) document.getElementById("setups-title")?.focus();
                })
              }
            />
          ))}
        </ul>
      )}

      {loadError && (
        <div role="alert" className="form-alert">
          <p>{loadError}</p>
          <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
            Reintentar
          </button>
        </div>
      )}
      {!loadError && !devices && <p role="status">Cargando tus dispositivos...</p>}
      {devices && devices.length === 0 && (
        <p className="form-notice" role="status">
          Para anotar cómo corrió necesitas registrar un dispositivo.{" "}
          <a href="#/dispositivos">Ir a Mis dispositivos</a>
        </p>
      )}
      {devices && devices.length > 0 && (
        <SetupForm
          idPrefix="setup-new"
          title="Agregar una configuración"
          submitLabel="Agregar configuración"
          initial={{
            deviceId: String(devices[0].id),
            emulatorId: "",
            performance: "playable",
            comment: "",
          }}
          resetOnSuccess
          devices={devices}
          emulators={emulators}
          error={errors.setupAdd}
          busy={busy("setupAdd")}
          onSubmit={(values) =>
            act("setupAdd", () => createSetup(token, userGameId, toCreate(values)))
          }
        />
      )}
    </>
  );
}

function toCreate(values: Values) {
  return {
    device_id: Number(values.deviceId),
    performance: values.performance,
    ...(values.emulatorId ? { emulator_id: Number(values.emulatorId) } : {}),
    ...(values.comment.trim() ? { comment: values.comment } : {}),
  };
}

function toChanges(values: Values) {
  return {
    device_id: Number(values.deviceId),
    performance: values.performance,
    emulator_id: values.emulatorId ? Number(values.emulatorId) : null,
    comment: values.comment.trim() ? values.comment : null,
  };
}

function SetupRow({
  setup,
  devices,
  emulators,
  error,
  busy,
  canEdit,
  onSave,
  onCancel,
  onDelete,
}: {
  setup: Setup;
  /** false mientras no se cargaron mis dispositivos (el formulario necesita la lista). */
  canEdit: boolean;
  devices: Device[];
  emulators: Emulator[];
  error: unknown;
  busy: boolean;
  onSave: (values: Values) => Promise<boolean>;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const editButton = useEditFocus(editing, `setup-${setup.id}-device`);
  const rowName = `${deviceLabel(setup.device)} (${PERFORMANCE_LABELS[setup.performance]})`;

  if (editing) {
    return (
      <li className="log-item">
        <SetupForm
          idPrefix={`setup-${setup.id}`}
          title={`Corregir ${deviceLabel(setup.device)}`}
          submitLabel="Guardar cambios"
          initial={{
            deviceId: String(setup.device_id),
            emulatorId: setup.emulator_id === null ? "" : String(setup.emulator_id),
            performance: setup.performance,
            comment: setup.comment ?? "",
          }}
          devices={devices}
          emulators={emulators}
          error={error}
          busy={busy}
          onSubmit={onSave}
          onDone={() => setEditing(false)}
          onCancel={() => {
            onCancel();
            setEditing(false);
          }}
        />
      </li>
    );
  }

  return (
    <li className="log-item">
      <p className="log-head">
        <b>{deviceLabel(setup.device)}</b>
      </p>
      <p className="row-meta">
        <span className="tag">{PERFORMANCE_LABELS[setup.performance]}</span>
        <span className="mono">{setup.emulator ? `Emulador: ${setup.emulator.name}` : "Sin emulador"}</span>
      </p>
      {setup.comment && <p>{setup.comment}</p>}
      <ErrorBox error={error} />
      <div className="actions">
        {canEdit && (
          <button
            ref={editButton}
            type="button"
            className="btn"
            aria-label={`Corregir ${rowName}`}
            onClick={() => setEditing(true)}
          >
            Corregir
          </button>
        )}
        <ConfirmAction
          label="Borrar configuración"
          ariaLabel={`Borrar configuración de ${rowName}`}
          question="¿Borrar esta configuración? No se puede deshacer."
          confirmLabel="Sí, borrar"
          busy={busy}
          onConfirm={onDelete}
        />
      </div>
    </li>
  );
}

function SetupForm({
  idPrefix,
  title,
  submitLabel,
  initial,
  resetOnSuccess = false,
  devices,
  emulators,
  error,
  busy,
  onSubmit,
  onDone,
  onCancel,
}: {
  idPrefix: string;
  title: string;
  submitLabel: string;
  initial: Values;
  resetOnSuccess?: boolean;
  devices: Device[];
  emulators: Emulator[];
  error: unknown;
  busy: boolean;
  onSubmit: (values: Values) => Promise<boolean>;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<Values>(initial);
  const set = (change: Partial<Values>) => setValues((current) => ({ ...current, ...change }));
  const titleId = `${idPrefix}-title`;

  return (
    <form
      className="form add-log"
      aria-labelledby={titleId}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        void onSubmit(values).then((ok) => {
          if (!ok) return;
          if (resetOnSuccess) setValues(initial);
          onDone?.();
        });
      }}
    >
      <h3 id={titleId} className="section-title">
        {title}
      </h3>
      <div className="form-row">
        <Field
          id={`${idPrefix}-device`}
          label="Dispositivo"
          errors={fieldMessages(error, "device_id")}
        >
          {(aria) => (
            <select
              {...aria}
              value={values.deviceId}
              onChange={(event) => set({ deviceId: event.target.value })}
            >
              {devices.map((device) => (
                <option key={device.id} value={device.id}>
                  {deviceLabel(device)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          id={`${idPrefix}-emulator`}
          label="Emulador (opcional)"
          errors={fieldMessages(error, "emulator_id")}
        >
          {(aria) => (
            <select
              {...aria}
              value={values.emulatorId}
              onChange={(event) => set({ emulatorId: event.target.value })}
            >
              <option value="">Sin emulador</option>
              {emulators.map((emulator) => (
                <option key={emulator.id} value={emulator.id}>
                  {emulator.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field
        id={`${idPrefix}-performance`}
        label="Rendimiento"
        errors={fieldMessages(error, "performance")}
      >
        {(aria) => (
          <select
            {...aria}
            value={values.performance}
            onChange={(event) => set({ performance: event.target.value as Performance })}
          >
            {PERFORMANCES.map((value) => (
              <option key={value} value={value}>
                {PERFORMANCE_LABELS[value]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        id={`${idPrefix}-comment`}
        label="Comentario (opcional)"
        errors={fieldMessages(error, "comment")}
      >
        {(aria) => (
          <textarea
            {...aria}
            rows={3}
            autoComplete="off"
            value={values.comment}
            onChange={(event) => set({ comment: event.target.value })}
          />
        )}
      </Field>
      <ErrorBox error={error} shown={["device_id", "emulator_id", "performance", "comment"]} />
      <div className="actions">
        <button type="submit" className="btn btn-primary" aria-disabled={busy || undefined}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}
