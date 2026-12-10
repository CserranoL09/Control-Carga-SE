/**
 * Filtros y orden de la lista de jugadores (URL + este navegador, como en Convocatorias).
 * Lógica pura.
 */
import { normalizeText } from "./callup-filters";
import type { StoredPlayer } from "./player-registry";

export type PlayerSort = "nombre" | "convocatorias" | "ultima" | "carga";

export interface PlayerFilterState {
  q: string;
  /** "todas" | posición | "sin" (sin posición) */
  posicion: string;
  estado: "activos" | "inactivos" | "todos";
  /** ids de convocatoria: jugadores que estuvieron en ALGUNA de ellas */
  convocatorias: string[];
  anio: string;
  orden: PlayerSort;
  invertir: boolean;
}

export const DEFAULT_PLAYER_FILTERS: PlayerFilterState = {
  q: "",
  posicion: "todas",
  estado: "activos",
  convocatorias: [],
  anio: "todos",
  orden: "nombre",
  invertir: false,
};

export const PLAYER_SORT_LABEL: Record<PlayerSort, string> = {
  nombre: "Nombre (A–Z)",
  convocatorias: "Nº de convocatorias",
  ultima: "Última convocatoria",
  carga: "Carga media",
};

export interface PlayerListItem {
  player: StoredPlayer;
  callUpIds: string[];
  /** Años en que estuvo convocado */
  years: number[];
  lastCallUp: { id: string; name: string; date: string } | null;
  cargaMedia: number | null;
}

export function isPlayerFiltered(f: PlayerFilterState): boolean {
  return JSON.stringify({ ...f, q: f.q.trim() }) !== JSON.stringify(DEFAULT_PLAYER_FILTERS);
}

export function filterPlayers(items: PlayerListItem[], f: PlayerFilterState): PlayerListItem[] {
  const words = normalizeText(f.q).split(" ").filter(Boolean);
  return items.filter(({ player: p, callUpIds, years }) => {
    if (f.estado === "activos" && !p.active) return false;
    if (f.estado === "inactivos" && p.active) return false;
    if (f.posicion === "sin" && p.position) return false;
    if (!["todas", "sin"].includes(f.posicion) && p.position !== f.posicion) return false;
    if (f.convocatorias.length && !f.convocatorias.some((id) => callUpIds.includes(id)))
      return false;
    if (f.anio !== "todos" && !years.includes(Number(f.anio))) return false;
    if (words.length) {
      const t = normalizeText([p.name, ...p.aliases, p.club, p.number].join(" "));
      if (!words.every((w) => t.includes(w))) return false;
    }
    return true;
  });
}

const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

export function sortPlayers(items: PlayerListItem[], f: PlayerFilterState): PlayerListItem[] {
  const byName = (a: PlayerListItem, b: PlayerListItem) =>
    collator.compare(a.player.name, b.player.name);
  const cmp: Record<PlayerSort, (a: PlayerListItem, b: PlayerListItem) => number> = {
    nombre: byName,
    convocatorias: (a, b) => b.callUpIds.length - a.callUpIds.length || byName(a, b),
    ultima: (a, b) =>
      (b.lastCallUp?.date ?? "").localeCompare(a.lastCallUp?.date ?? "") || byName(a, b),
    carga: (a, b) => (b.cargaMedia ?? -1) - (a.cargaMedia ?? -1) || byName(a, b),
  };
  const dir = f.invertir ? -1 : 1;
  return [...items].sort((a, b) => dir * cmp[f.orden](a, b));
}

// ─── URL y almacenamiento ─────────────────────────────────────────────────────

const KEY = "ignite-filtros-jugadores";
const URL_KEYS = ["q", "pos", "estado", "conv", "anio", "orden", "inv"];

function sanitize(raw: Partial<Record<string, unknown>>): PlayerFilterState {
  const d = DEFAULT_PLAYER_FILTERS;
  const estado = ["activos", "inactivos", "todos"].includes(String(raw.estado))
    ? (raw.estado as PlayerFilterState["estado"])
    : d.estado;
  const orden = Object.keys(PLAYER_SORT_LABEL).includes(String(raw.orden))
    ? (raw.orden as PlayerSort)
    : d.orden;
  const anio = /^\d{4}$/.test(String(raw.anio)) ? String(raw.anio) : "todos";
  const conv = Array.isArray(raw.convocatorias)
    ? raw.convocatorias.map(String).filter(Boolean)
    : [];
  return {
    q: typeof raw.q === "string" ? raw.q.slice(0, 100) : "",
    posicion: typeof raw.posicion === "string" && raw.posicion ? raw.posicion : d.posicion,
    estado,
    convocatorias: conv,
    anio,
    orden,
    invertir: raw.invertir === true,
  };
}

export function hasPlayerUrlFilters(p: URLSearchParams) {
  return URL_KEYS.some((k) => p.has(k));
}

export function playerFiltersFromUrl(p: URLSearchParams): PlayerFilterState {
  return sanitize({
    q: p.get("q") ?? "",
    posicion: p.get("pos") ?? undefined,
    estado: p.get("estado") ?? undefined,
    convocatorias: (p.get("conv") ?? "").split(",").filter(Boolean),
    anio: p.get("anio") ?? undefined,
    orden: p.get("orden") ?? undefined,
    invertir: p.get("inv") === "1",
  });
}

export function playerFiltersToUrl(f: PlayerFilterState): URLSearchParams {
  const d = DEFAULT_PLAYER_FILTERS;
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.posicion !== d.posicion) p.set("pos", f.posicion);
  if (f.estado !== d.estado) p.set("estado", f.estado);
  if (f.convocatorias.length) p.set("conv", f.convocatorias.join(","));
  if (f.anio !== d.anio) p.set("anio", f.anio);
  if (f.orden !== d.orden) p.set("orden", f.orden);
  if (f.invertir) p.set("inv", "1");
  return p;
}

export function loadPlayerFilters(): PlayerFilterState {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitize(JSON.parse(raw)) : DEFAULT_PLAYER_FILTERS;
  } catch {
    return DEFAULT_PLAYER_FILTERS;
  }
}

export function savePlayerFilters(f: PlayerFilterState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(f));
  } catch {
    /* sin almacenamiento */
  }
}
