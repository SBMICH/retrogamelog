import { useEffect, useState } from "react";
import { ApiError } from "../api/auth";
import {
  createDevice,
  deleteDevice,
  listDeviceModels,
  listMyDevices,
  updateDevice,
  type Device,
  type DeviceModel,
} from "../api/devices";
import { useProtected } from "../auth/useProtected";
import { ConfirmAction } from "../components/ConfirmAction";
import { ErrorBox } from "../components/ErrorBox";
import { Field } from "../components/Field";
import { Window } from "../components/Window";
import { useEditFocus } from "../hooks/useEditFocus";
import { useSections } from "../hooks/useSections";
import { fieldMessages } from "../lib/errors";
import { deviceLabel, modelName } from "../lib/format";

interface Props {
  navigate: (to: string) => void;
}

/** El 409 de borrar un dispositivo con configuraciones se explica; el resto, como siempre. */
function deleteError(error: unknown): unknown {
  if (error instanceof ApiError && error.status === 409) {
    return new ApiError(
      409,
      "Este dispositivo tiene configuraciones en tus juegos. Quítalas desde el detalle de cada juego (sección Cómo corrió) antes de borrarlo.",
    );
  }
  return error;
}

function ModelSelect({
  id,
  models,
  value,
  onChange,
  errors,
  allowEmpty = true,
}: {
  id: string;
  models: DeviceModel[];
  value: string;
  onChange: (value: string) => void;
  errors?: string[];
  /** Con false (al editar) no hay opción vacía: el dispositivo siempre tiene un modelo. */
  allowEmpty?: boolean;
}) {
  return (
    <Field id={id} label="Modelo" errors={errors}>
      {(aria) => (
        <select {...aria} value={value} onChange={(event) => onChange(event.target.value)}>
          {allowEmpty && <option value="">Elige un modelo</option>}
          {models.map((model) => (
            <option key={model.id} value={model.id}>
              {modelName(model)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** Mis dispositivos (H8): lista, alta, cambio de modelo o apodo y borrado con confirmación. */
export function DevicesPage({ navigate }: Props) {
  const { token, unauthorized } = useProtected(navigate);
  const { mounted, busy, errors, run, clear } = useSections(unauthorized);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [models, setModels] = useState<DeviceModel[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [newModel, setNewModel] = useState("");
  const [newNickname, setNewNickname] = useState("");
  const [newModelMissing, setNewModelMissing] = useState(false);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setLoadError(null);
    Promise.all([listMyDevices(token, controller.signal), listDeviceModels(controller.signal)])
      .then(([mine, available]) => {
        if (controller.signal.aborted) return;
        setDevices(mine);
        setModels(available);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || unauthorized(caught)) return;
        setLoadError(
          caught instanceof ApiError && caught.status === 0
            ? caught.message
            : "No se pudieron cargar tus dispositivos. Inténtalo de nuevo.",
        );
      });
    return () => controller.abort();
  }, [token, attempt, unauthorized]);

  if (!token) return null;

  if (!devices) {
    return (
      <Window title="Mis dispositivos" titleId="devices-title" level={1}>
        {loadError ? (
          <div role="alert" className="form-alert">
            <p>{loadError}</p>
            <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
              Reintentar
            </button>
          </div>
        ) : (
          <p role="status">Cargando tus dispositivos...</p>
        )}
      </Window>
    );
  }

  async function onAdd() {
    if (busy("add")) return;
    if (newModel === "") {
      setNewModelMissing(true);
      return;
    }
    setNewModelMissing(false);
    const nickname = newNickname.trim();
    const created = await run("add", () =>
      createDevice(token!, {
        device_model_id: Number(newModel),
        ...(nickname ? { nickname } : {}),
      }),
    );
    if (!created || !mounted.current) return;
    setDevices((current) => [...(current ?? []), created]);
    setNewModel("");
    setNewNickname("");
  }

  return (
    <div className="stack-pages">
      <Window title="Mis dispositivos" titleId="devices-title" level={1}>
        <p>Las consolas, portátiles o equipos en los que juegas. Los usas en "Cómo corrió" de cada juego.</p>
        {devices.length === 0 ? (
          <p role="status" className="form-notice">
            Todavía no tienes dispositivos. Agrega el primero abajo.
          </p>
        ) : (
          <ul className="log-list" aria-label="Mis dispositivos">
            {devices.map((device) => (
              <DeviceRow
                key={device.id}
                device={device}
                models={models}
                busy={busy(`device-${device.id}`)}
                error={errors[`device-${device.id}`]}
                onCancel={() => clear(`device-${device.id}`)}
                onSave={async (changes) => {
                  const updated = await run(`device-${device.id}`, () =>
                    updateDevice(token, device.id, changes),
                  );
                  if (!updated || !mounted.current) return false;
                  setDevices((current) =>
                    (current ?? []).map((item) => (item.id === updated.id ? updated : item)),
                  );
                  return true;
                }}
                onDelete={async () => {
                  const removed = await run(`device-${device.id}`, async () => {
                    try {
                      await deleteDevice(token, device.id);
                    } catch (caught) {
                      // Ya no existe (404): lo mismo que borrado, la fila sale de la lista.
                      if (!(caught instanceof ApiError && caught.status === 404)) {
                        throw deleteError(caught);
                      }
                    }
                    return true;
                  });
                  if (removed && mounted.current) {
                    setDevices((current) => (current ?? []).filter((item) => item.id !== device.id));
                    // La fila con el foco desaparece: el foco pasa al título de la pantalla.
                    document.getElementById("devices-title")?.focus();
                  }
                }}
              />
            ))}
          </ul>
        )}
      </Window>

      <Window title="Agregar un dispositivo" titleId="add-device-title">
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            void onAdd();
          }}
        >
          <ModelSelect
            id="new-device-model"
            models={models}
            value={newModel}
            onChange={(value) => {
              setNewModel(value);
              setNewModelMissing(false);
            }}
            errors={[
              ...(newModelMissing ? ["Elige un modelo."] : []),
              ...fieldMessages(errors.add, "device_model_id"),
            ]}
          />
          <Field
            id="new-device-nickname"
            label="Apodo (opcional)"
            hint="Por ejemplo, el de tu portátil del sofá."
            errors={fieldMessages(errors.add, "nickname")}
          >
            {(aria) => (
              <input
                {...aria}
                type="text"
                maxLength={100}
                autoComplete="off"
                value={newNickname}
                onChange={(event) => setNewNickname(event.target.value)}
              />
            )}
          </Field>
          <ErrorBox error={errors.add} shown={["device_model_id", "nickname"]} />
          <button type="submit" className="btn btn-primary" aria-disabled={busy("add") || undefined}>
            Agregar dispositivo
          </button>
        </form>
      </Window>
    </div>
  );
}

function DeviceRow({
  device,
  models,
  busy,
  error,
  onSave,
  onCancel,
  onDelete,
}: {
  device: Device;
  models: DeviceModel[];
  busy: boolean;
  error: unknown;
  onSave: (changes: { device_model_id: number; nickname: string | null }) => Promise<boolean>;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const changeButton = useEditFocus(editing, `device-model-${device.id}`);
  const [model, setModel] = useState(String(device.device_model.id));
  const [nickname, setNickname] = useState(device.nickname ?? "");

  if (editing) {
    return (
      <li className="log-item">
        <form
          className="form"
          aria-label={`Cambiar ${modelName(device.device_model)}`}
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            const trimmed = nickname.trim();
            void onSave({
              device_model_id: Number(model),
              nickname: trimmed === "" ? null : trimmed,
            }).then((ok) => {
              if (ok) setEditing(false);
            });
          }}
        >
          <ModelSelect
            id={`device-model-${device.id}`}
            models={models}
            value={model}
            allowEmpty={false}
            onChange={setModel}
            errors={fieldMessages(error, "device_model_id")}
          />
          <Field
            id={`device-nickname-${device.id}`}
            label="Apodo"
            errors={fieldMessages(error, "nickname")}
          >
            {(aria) => (
              <input
                {...aria}
                type="text"
                maxLength={100}
                autoComplete="off"
                value={nickname}
                onChange={(event) => setNickname(event.target.value)}
              />
            )}
          </Field>
          <ErrorBox error={error} shown={["device_model_id", "nickname"]} />
          <div className="actions">
            <button type="submit" className="btn btn-primary" aria-disabled={busy || undefined}>
              Guardar cambios
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                onCancel();
                setEditing(false);
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="log-item">
      <p className="log-head">
        <b>{modelName(device.device_model)}</b>
      </p>
      <p className="mono">{device.nickname ? `Apodo: ${device.nickname}` : "Sin apodo"}</p>
      <ErrorBox error={error} />
      <div className="actions">
        <button
          ref={changeButton}
          type="button"
          className="btn"
          aria-label={`Cambiar ${deviceLabel(device)}`}
          onClick={() => {
            setModel(String(device.device_model.id));
            setNickname(device.nickname ?? "");
            setEditing(true);
          }}
        >
          Cambiar
        </button>
        <ConfirmAction
          label="Borrar dispositivo"
          ariaLabel={`Borrar ${deviceLabel(device)}`}
          question={`¿Borrar ${modelName(device.device_model)}${device.nickname ? ` (${device.nickname})` : ""}? No se puede deshacer.`}
          confirmLabel="Sí, borrar"
          busy={busy}
          onConfirm={onDelete}
        />
      </div>
    </li>
  );
}
