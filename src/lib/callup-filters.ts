/**
 * Buscar, filtrar y ordenar convocatorias (pantalla de inicio).
 * Lógica pura, sin React: se puede probar aparte.
 */
import type { StoredCallUp, StoredSession } from "./store";

export type EstadoFiltro = "todas" | "en-curso" | "finalizadas";
export type TipoConvocatoria = "clasificacion" | "amistosos" | "eurocopa" | "otra";
export type TipoFiltro = "todos" | TipoConvocatoria;
export type Orden = "recientes" | "antiguas" | "nombre" | "duracion" | "sesiones";

export interface CallUpFilterState {
  q: string;
  estado: EstadoFiltro;
  /** "todos" o un año ("2025") */
  anio: string;
  tipo: TipoFiltro;
  orden: Orden;
  /** Invierte el orden elegido */
  invertir: boolean;
  /** Las convocatorias "En curso" siempre arriba */
  fijarEnCurso: boolean;
}

export const DEFAULT_FILTERS: CallUpFilterState = {
  q: "",
  estado: "todas",
  anio: "todos",
  tipo: "todos",
  orden: "recientes",
  invertir: false,
  fijarEnCurso: true,
};

export const TIPO_LABEL: Record<TipoConvocatoria, string> = {
  clasificacion: "Clasificación",
  amistosos: "Amistosos",
  eurocopa: "Eurocopa",
  otra: "Otra competición",
};

export const ORDEN_LABEL: Record<Orden, string> = {
  recientes: "Más recientes primero",
  antiguas: "Más antiguas primero",
  nombre: "Nombre (A–Z)",
  duracion: "Duración (días)",
  sesiones: "Nº de sesiones",
};

/** Sin tildes, en minúsculas y con espacios simples */
export function normalizeText(s: string): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Tipo deducido del nombre ("— Clasificación EURO 26", "— Amistosos", "— Eurocopa 2026"…) */
export function callUpType(name: string): TipoConvocatoria {
  const n = normalizeText(name);
  if (n.includes("eurocopa")) return "eurocopa";
  if (n.includes("clasificacion")) return "clasificacion";
  if (n.includes("amistoso")) return "amistosos";
  return "otra";
}

/** Rivales escritos entre paréntesis en el nombre: "… (Suiza, Bosnia)" */
export function callUpRivals(name: string): string[] {
  const m = String(name ?? "").match(/\(([^)]*)\)\s*$/);
  return m
    ? m[1]
        .split(/[,/·]| y /)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

export function callUpDays(c: StoredCallUp): number {
  const a = Date.parse(c.startDate);
  const b = Date.parse(c.endDate);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000) + 1;
}

/** Años que toca la convocatoria (una que cruza de año está en los dos) */
export function callUpYears(c: StoredCallUp): number[] {
  const a = Number(c.startDate?.slice(0, 4));
  const b = Number(c.endDate?.slice(0, 4)) || a;
  if (!a) return [];
  const out: number[] = [];
  for (let y = a; y <= Math.max(a, b); y++) out.push(y);
  return out;
}

export function availableYears(callUps: StoredCallUp[]): number[] {
  return [...new Set(callUps.flatMap(callUpYears))].sort((a, b) => b - a);
}

/** Texto en el que busca el buscador: nombre, sede, rivales y observaciones */
function searchText(c: StoredCallUp): string {
  const notas = (c.notes ?? "").replace(/\[importado del Excel\]/g, "");
  return normalizeText([c.name, c.location, callUpRivals(c.name).join(" "), notas].join(" "));
}

export function isFiltered(f: CallUpFilterState): boolean {
  return (
    f.q.trim() !== "" ||
    f.estado !== DEFAULT_FILTERS.estado ||
    f.anio !== DEFAULT_FILTERS.anio ||
    f.tipo !== DEFAULT_FILTERS.tipo ||
    f.orden !== DEFAULT_FILTERS.orden ||
    f.invertir !== DEFAULT_FILTERS.invertir ||
    f.fijarEnCurso !== DEFAULT_FILTERS.fijarEnCurso
  );
}

export function sessionCounts(sessions: StoredSession[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of sessions) m.set(s.callUpId, (m.get(s.callUpId) ?? 0) + 1);
  return m;
}

export function filterCallUps(callUps: StoredCallUp[], f: CallUpFilterState): StoredCallUp[] {
  const words = normalizeText(f.q).split(" ").filter(Boolean);
  return callUps.filter((c) => {
    if (f.estado === "en-curso" && c.status !== "En curso") return false;
    if (f.estado === "finalizadas" && c.status !== "Finalizada") return false;
    if (f.anio !== "todos" && !callUpYears(c).includes(Number(f.anio))) return false;
    if (f.tipo !== "todos" && callUpType(c.name) !== f.tipo) return false;
    if (words.length) {
      const t = searchText(c);
      if (!words.every((w) => t.includes(w))) return false;
    }
    return true;
  });
}

const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

export function sortCallUps(
  callUps: StoredCallUp[],
  f: CallUpFilterState,
  sesiones: Map<string, number> = new Map(),
): StoredCallUp[] {
  const byDate = (a: StoredCallUp, b: StoredCallUp) =>
    a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate);
  let cmp: (a: StoredCallUp, b: StoredCallUp) => number;
  switch (f.orden) {
    case "antiguas":
      cmp = byDate;
      break;
    case "nombre":
      cmp = (a, b) => collator.compare(a.name, b.name);
      break;
    case "duracion":
      cmp = (a, b) => callUpDays(b) - callUpDays(a) || byDate(b, a);
      break;
    case "sesiones":
      cmp = (a, b) => (sesiones.get(b.id) ?? 0) - (sesiones.get(a.id) ?? 0) || byDate(b, a);
      break;
    default:
      cmp = (a, b) => byDate(b, a);
  }
  const dir = f.invertir ? -1 : 1;
  return [...callUps].sort((a, b) => {
    if (f.fijarEnCurso) {
      const pa = a.status === "En curso" ? 0 : 1;
      const pb = b.status === "En curso" ? 0 : 1;
      if (pa !== pb) return pa - pb;
    }
    return dir * cmp(a, b);
  });
}

export interface CallUpGroup {
  /** Encabezado ("En curso", "2026"…) o null si no se agrupa */
  title: string | null;
  items: StoredCallUp[];
}

/** Agrupa por año (de inicio) solo si se ordena por fecha */
export function groupCallUps(sorted: StoredCallUp[], f: CallUpFilterState): CallUpGroup[] {
  const porFecha = f.orden === "recientes" || f.orden === "antiguas";
  if (!porFecha) return [{ title: null, items: sorted }];
  const groups: CallUpGroup[] = [];
  for (const c of sorted) {
    const title =
      f.fijarEnCurso && c.status === "En curso"
        ? "En curso"
        : c.startDate?.slice(0, 4) || "Sin fecha";
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.items.push(c);
    else groups.push({ title, items: [c] });
  }
  return groups;
}

// ─── Guardar en la URL y en este navegador ─────────────────────────────────────

const STORAGE_KEY = "ignite-filtros-convocatorias";
const ESTADOS: EstadoFiltro[] = ["todas", "en-curso", "finalizadas"];
const TIPOS: TipoFiltro[] = ["todos", "clasificacion", "amistosos", "eurocopa", "otra"];
const ORDENES: Orden[] = ["recientes", "antiguas", "nombre", "duracion", "sesiones"];

function sanitize(raw: Partial<Record<keyof CallUpFilterState, unknown>>): CallUpFilterState {
  const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T =>
    ok.includes(v as T) ? (v as T) : d;
  const anio = String(raw.anio ?? "todos");
  return {
    q: typeof raw.q === "string" ? raw.q.slice(0, 100) : "",
    estado: pick(raw.estado, ESTADOS, DEFAULT_FILTERS.estado),
    anio: /^\d{4}$/.test(anio) ? anio : "todos",
    tipo: pick(raw.tipo, TIPOS, DEFAULT_FILTERS.tipo),
    orden: pick(raw.orden, ORDENES, DEFAULT_FILTERS.orden),
    invertir: raw.invertir === true,
    fijarEnCurso: raw.fijarEnCurso !== false,
  };
}

const URL_KEYS = ["q", "estado", "anio", "tipo", "orden", "inv", "fijar"];

export function hasUrlFilters(params: URLSearchParams): boolean {
  return URL_KEYS.some((k) => params.has(k));
}

export function filtersFromUrl(params: URLSearchParams): CallUpFilterState {
  return sanitize({
    q: params.get("q") ?? "",
    estado: params.get("estado") ?? undefined,
    anio: params.get("anio") ?? undefined,
    tipo: params.get("tipo") ?? undefined,
    orden: params.get("orden") ?? undefined,
    invertir: params.get("inv") === "1",
    fijarEnCurso: params.get("fijar") !== "0",
  });
}

/** Solo lo que difiere de lo predeterminado, para URLs cortas */
export function filtersToUrl(f: CallUpFilterState): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.estado !== DEFAULT_FILTERS.estado) p.set("estado", f.estado);
  if (f.anio !== DEFAULT_FILTERS.anio) p.set("anio", f.anio);
  if (f.tipo !== DEFAULT_FILTERS.tipo) p.set("tipo", f.tipo);
  if (f.orden !== DEFAULT_FILTERS.orden) p.set("orden", f.orden);
  if (f.invertir) p.set("inv", "1");
  if (!f.fijarEnCurso) p.set("fijar", "0");
  return p;
}

export function loadStoredFilters(): CallUpFilterState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitize(JSON.parse(raw)) : DEFAULT_FILTERS;
  } catch {
    return DEFAULT_FILTERS;
  }
}

export function saveStoredFilters(f: CallUpFilterState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(f));
  } catch {
    /* sin almacenamiento: la barra funciona igual, sin recordar */
  }
}
