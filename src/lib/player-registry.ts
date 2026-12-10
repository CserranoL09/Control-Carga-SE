/**
 * Fichas de jugadores (pestaña "Jugadores" de la hoja) y sus fotos.
 *
 * - La lista llega con cada lectura normal del Apps Script, SIN fotos (solo `fotoActualizada`).
 * - Las fotos se piden aparte (?solo=jugadores) solo cuando cambian, y se guardan en este
 *   navegador por id + fotoActualizada. Así getPlayerPhoto() es síncrono y rápido.
 * - resolvePlayer(nombreDelForm) busca la ficha por id → nombre → alias (sin tildes ni mayúsculas).
 */
import { useSyncExternalStore } from "react";
import { getAppsScriptUrl } from "./config";

export const POSICIONES = ["Portero", "Cierre", "Ala", "Pívot", "Universal"] as const;
export type Posicion = (typeof POSICIONES)[number] | "";

export interface StoredPlayer {
  id: string;
  name: string;
  aliases: string[];
  position: Posicion;
  number: string;
  club: string;
  birthDate: string;
  active: boolean;
  /** Cuándo cambió la foto ("" = sin foto) */
  photoUpdated: string;
  notes: string;
}

const LIST_KEY = "ignite-jugadores";
const PHOTO_KEY = "ignite-jugadores-fotos";

/** Misma normalización que samePlayer() de store.ts */
export function playerKey(name: string): string {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

// ─── Estado ───────────────────────────────────────────────────────────────────

let players: StoredPlayer[] = [];
let photos: Record<string, { v: string; url: string }> = {};
/** false hasta que el Apps Script devuelva la lista (versión anterior: no hay pestaña) */
let supported = false;
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version++;
  listeners.forEach((l) => l());
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sin almacenamiento o lleno: funciona igual, sin recordar */
  }
}

// Copia guardada: la app muestra fichas y fotos al instante (también sin conexión)
{
  const saved = readJson<{ players?: StoredPlayer[]; supported?: boolean }>(LIST_KEY, {});
  players = Array.isArray(saved.players) ? saved.players : [];
  supported = !!saved.supported;
  photos = readJson(PHOTO_KEY, {});
}

export function mapScriptPlayer(r: Record<string, unknown>): StoredPlayer {
  const s = (v: unknown) => String(v ?? "").trim();
  const activo = s(r.activo).toLowerCase();
  return {
    id: s(r.id),
    name: s(r.nombre),
    aliases: s(r.alias)
      .split("|")
      .map((a) => a.trim())
      .filter(Boolean),
    position: (POSICIONES as readonly string[]).includes(s(r.posicion))
      ? (s(r.posicion) as Posicion)
      : "",
    number: s(r.dorsal),
    club: s(r.club),
    birthDate: s(r.fechaNacimiento).slice(0, 10),
    active: !["no", "false", "0"].includes(activo),
    photoUpdated: s(r.fotoActualizada),
    notes: s(r.notas),
  };
}

export function toScriptPlayer(p: StoredPlayer, foto?: string): Record<string, string> {
  const o: Record<string, string> = {
    id: p.id,
    nombre: p.name.trim(),
    alias: p.aliases
      .map((a) => a.trim())
      .filter(Boolean)
      .join("|"),
    posicion: p.position,
    dorsal: p.number.trim(),
    club: p.club.trim(),
    fechaNacimiento: p.birthDate,
    activo: p.active ? "sí" : "no",
    notas: p.notes,
  };
  if (foto !== undefined) o.foto = foto;
  return o;
}

/** Lo llama store.ts con cada lectura del Apps Script (`data.players`) */
export function setRegistryPlayers(raw: unknown) {
  if (!Array.isArray(raw)) return; // Apps Script anterior: se mantiene lo guardado
  const list = raw
    .map((r) => mapScriptPlayer(r as Record<string, unknown>))
    .filter((p) => p.id && p.name);
  const changed = JSON.stringify(list) !== JSON.stringify(players) || !supported;
  players = list;
  supported = true;
  if (changed) {
    writeJson(LIST_KEY, { players, supported });
    emit();
  }
  syncPhotos();
}

/** Tras guardar desde la app: refleja el cambio sin esperar a otra lectura */
export function upsertRegistryPlayer(p: StoredPlayer, photoUrl?: string | null) {
  const i = players.findIndex((x) => x.id === p.id);
  players = i === -1 ? [...players, p] : players.map((x) => (x.id === p.id ? p : x));
  if (photoUrl === null) delete photos[p.id];
  else if (photoUrl) photos[p.id] = { v: p.photoUpdated, url: photoUrl };
  writeJson(LIST_KEY, { players, supported });
  writeJson(PHOTO_KEY, photos);
  emit();
}

// ─── Fotos ────────────────────────────────────────────────────────────────────

let syncing: Promise<void> | null = null;

/** Descarga las fotos solo si alguna cambió desde la copia guardada */
export function syncPhotos(force = false): Promise<void> {
  const pending = players.some((p) => p.photoUpdated && photos[p.id]?.v !== p.photoUpdated);
  // Quitar las que ya no tienen foto
  let removed = false;
  for (const id of Object.keys(photos)) {
    const p = players.find((x) => x.id === id);
    if (!p || !p.photoUpdated) {
      delete photos[id];
      removed = true;
    }
  }
  if (removed) {
    writeJson(PHOTO_KEY, photos);
    emit();
  }
  if ((!pending && !force) || syncing) return syncing ?? Promise.resolve();
  if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.resolve();
  syncing = (async () => {
    try {
      const url = new URL(getAppsScriptUrl());
      url.searchParams.set("solo", "jugadores");
      const res = await fetch(url.toString(), { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data.players)) return;
      const next: typeof photos = {};
      for (const r of data.players as Record<string, unknown>[]) {
        const id = String(r.id ?? "");
        const foto = String(r.foto ?? "");
        if (id && foto.startsWith("data:image/"))
          next[id] = { v: String(r.fotoActualizada ?? ""), url: foto };
      }
      photos = next;
      writeJson(PHOTO_KEY, photos);
      emit();
    } catch {
      /* sin red: se queda con las fotos guardadas */
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

// ─── Consultas ────────────────────────────────────────────────────────────────

export function getRegistryPlayers(): StoredPlayer[] {
  return players;
}

export function isRegistrySupported(): boolean {
  return supported;
}

/** Ficha de un nombre del Form (o de un id): id → nombre → alias */
export function resolvePlayer(nameOrId: string): StoredPlayer | undefined {
  if (!nameOrId) return undefined;
  const byId = players.find((p) => p.id === nameOrId);
  if (byId) return byId;
  const k = playerKey(nameOrId);
  return (
    players.find((p) => playerKey(p.name) === k) ??
    players.find((p) => p.aliases.some((a) => playerKey(a) === k))
  );
}

/** Todos los nombres con que aparece un jugador (nombre + alias) */
export function playerNames(p: StoredPlayer): string[] {
  return [p.name, ...p.aliases];
}

/** Foto subida desde la app para ese nombre del Form, o "" */
export function getRegistryPhoto(name: string): string {
  const p = resolvePlayer(name);
  return (p && photos[p.id]?.url) || "";
}

export function getPlayerPhotoById(id: string): string {
  return photos[id]?.url ?? "";
}

/** Para que un componente se vuelva a pintar cuando cambian fichas o fotos */
export function usePlayerRegistry(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => version,
  );
}

export function newPlayerId(name: string): string {
  const slug = playerKey(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return `j-${slug || "jugador"}-${Date.now().toString(36).slice(-4)}`;
}
