import { API_URL } from "./client";
import { send } from "./auth";
import { idSegment } from "./ids";
import { authHeaders, listAll } from "./catalog";

export type Performance = "perfect" | "playable" | "issues" | "unplayable";

export interface DeviceModel {
  id: number;
  brand: string;
  name: string;
}

export interface Emulator {
  id: number;
  name: string;
}

export interface Device {
  id: number;
  device_model: DeviceModel;
  nickname: string | null;
  created_at: string;
}

/** El dispositivo de una configuración (SetupDevice del backend). */
export interface SetupDevice {
  id: number;
  nickname: string | null;
  device_model: DeviceModel;
}

/** Una configuración de un juego: cómo corrió (SetupOut del backend). */
export interface Setup {
  id: number;
  device_id: number;
  emulator_id: number | null;
  device: SetupDevice;
  emulator: Emulator | null;
  performance: Performance;
  comment: string | null;
  created_at: string;
}

export interface SetupCreate {
  device_id: number;
  performance: Performance;
  emulator_id?: number;
  comment?: string;
}

export interface SetupChanges {
  device_id?: number;
  performance?: Performance;
  emulator_id?: number | null;
  comment?: string | null;
}

function jsonRequest(token: string, method: string, body: unknown) {
  return {
    method,
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function listDeviceModels(signal?: AbortSignal): Promise<DeviceModel[]> {
  return listAll<DeviceModel>("/api/v1/device-models", signal);
}

export function listEmulators(signal?: AbortSignal): Promise<Emulator[]> {
  return listAll<Emulator>("/api/v1/emulators", signal);
}

export function listMyDevices(token: string, signal?: AbortSignal): Promise<Device[]> {
  return listAll<Device>("/api/v1/me/devices", signal, token);
}

export async function createDevice(
  token: string,
  data: { device_model_id: number; nickname?: string },
): Promise<Device> {
  const response = await send(`${API_URL}/api/v1/me/devices`, jsonRequest(token, "POST", data));
  return (await response.json()) as Device;
}

export async function updateDevice(
  token: string,
  id: number,
  changes: { device_model_id?: number; nickname?: string | null },
): Promise<Device> {
  const response = await send(
    `${API_URL}/api/v1/me/devices/${idSegment(id)}`,
    jsonRequest(token, "PATCH", changes),
  );
  return (await response.json()) as Device;
}

export async function deleteDevice(token: string, id: number): Promise<void> {
  await send(`${API_URL}/api/v1/me/devices/${idSegment(id)}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export async function createSetup(
  token: string,
  userGameId: number,
  data: SetupCreate,
): Promise<Setup> {
  const response = await send(
    `${API_URL}/api/v1/me/games/${idSegment(userGameId)}/setups`,
    jsonRequest(token, "POST", data),
  );
  return (await response.json()) as Setup;
}

export async function updateSetup(
  token: string,
  setupId: number,
  changes: SetupChanges,
): Promise<Setup> {
  const response = await send(
    `${API_URL}/api/v1/me/setups/${idSegment(setupId)}`,
    jsonRequest(token, "PATCH", changes),
  );
  return (await response.json()) as Setup;
}

export async function deleteSetup(token: string, setupId: number): Promise<void> {
  await send(`${API_URL}/api/v1/me/setups/${idSegment(setupId)}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}
