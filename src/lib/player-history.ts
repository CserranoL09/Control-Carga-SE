/**
 * Histórico de cada jugador en TODAS las convocatorias (página Jugadores y su ficha).
 * Usa los mismos cálculos que dentro de cada convocatoria:
 *   - calcSessionMetrics: qué respuesta va con qué sesión, carga = RPE × duración.
 *   - calcZSessions: minutos jugados en partidos y Z-score de fatiga y carga.
 * Lógica pura (sin React).
 */
import type { FormResponse } from "./sheets-service";
import type { StoredCallUp, StoredMinutes, StoredSession } from "./store";
import { calcSessionMetrics, calcACWRSeries } from "./metrics";
import { calcZSessions } from "./zscore";
import { callUpType, normalizeText, type TipoConvocatoria } from "./callup-filters";
import { playerKey, playerNames, resolvePlayer, type StoredPlayer } from "./player-registry";

export interface HistoryRow {
  callUpId: string;
  callUpName: string;
  sessionId: string;
  date: string;
  dayLabel: string;
  type: string;
  duration: number;
  isMatch: boolean;
  /** Nombre con que respondió en el Form (para enlazar a su ficha en la convocatoria) */
  formName: string;
  hasResponse: boolean;
  rpe: number | null;
  fatiga: number | null;
  /** RPE × duración: la carga que muestra la app en la convocatoria */
  carga: number | null;
  /** Fatiga × duración */
  fatigaUA: number | null;
  /** Minutos jugados (partidos con minutos registrados) */
  minutos: number | null;
  /** RPE × tiempo jugado (la del Z-score / BBDD) */
  cargaJugada: number | null;
  zFatiga: number | null;
  zCarga: number | null;
}

export interface AllHistoryData {
  callUps: StoredCallUp[];
  sessions: StoredSession[];
  responses: FormResponse[];
  minutes: StoredMinutes[];
}

/** Clave de jugador: la ficha si la hay; si no, el nombre del Form normalizado */
export function keyFor(formName: string): string {
  const p = resolvePlayer(formName);
  return p ? `id:${p.id}` : `n:${playerKey(formName)}`;
}

/**
 * Filas de TODAS las sesiones de TODAS las convocatorias, agrupadas por jugador.
 * Un jugador aparece en una convocatoria si respondió al menos una vez en ella;
 * las sesiones de esa convocatoria sin respuesta suyas van con hasResponse = false.
 */
export function buildAllHistory(data: AllHistoryData): Map<string, HistoryRow[]> {
  const out = new Map<string, HistoryRow[]>();
  for (const c of data.callUps) {
    const ses = data.sessions.filter((s) => s.callUpId === c.id);
    if (!ses.length) continue;
    const resp = data.responses.filter((r) => r.fecha >= c.startDate && r.fecha <= c.endDate);
    // Todas las sesiones para emparejar respuestas igual que en la convocatoria; luego fuera los días libres
    const metrics = calcSessionMetrics(ses, resp).filter((m) => m.type !== "LIBRE");
    const z = new Map(
      calcZSessions(
        metrics,
        data.minutes.filter((m) => m.callUpId === c.id),
      ).map((x) => [x.sessionId, x]),
    );
    // Jugadores de la convocatoria (por ficha o nombre) y el nombre que usaron
    const names = new Map<string, string>();
    for (const r of resp) {
      const k = keyFor(r.jugador);
      if (!names.has(k)) names.set(k, r.jugador);
    }
    for (const [k, formName] of names) {
      const rows: HistoryRow[] = metrics.map((m) => {
        const jug = Object.keys(m.playerRPE).find((j) => keyFor(j) === k);
        const zs = z.get(m.sessionId);
        const zr = jug && zs ? zs.rows.find((r) => r.jugador === jug) : undefined;
        const has = jug !== undefined;
        const isMatch = m.type.includes("PARTIDO");
        return {
          callUpId: c.id,
          callUpName: c.name,
          sessionId: m.sessionId,
          date: m.date,
          dayLabel: m.dayLabel,
          type: m.type,
          duration: m.duration,
          isMatch,
          formName: jug ?? formName,
          hasResponse: has,
          rpe: has ? m.playerRPE[jug] : null,
          fatiga: has ? m.playerFatigue[jug] : null,
          carga: has ? m.playerRpeUA[jug] : null,
          fatigaUA: has ? m.playerUA[jug] : null,
          minutos: isMatch && zr && !zr.sinMinutos ? zr.tiempo : null,
          cargaJugada: zr ? zr.cargaIndividual : null,
          zFatiga: zr?.zFatiga ?? null,
          zCarga: zr?.zCarga ?? null,
        };
      });
      out.set(k, [...(out.get(k) ?? []), ...rows]);
    }
  }
  for (const rows of out.values())
    rows.sort(
      (a, b) => a.date.localeCompare(b.date) || slotOrder(a.dayLabel) - slotOrder(b.dayLabel),
    );
  return out;
}

const slotOrder = (l: string) => ({ M: 1, "M-T": 2, "": 3, T: 4 })[l] ?? 9;

/** Nombres del Form de un jugador (todas las grafías usadas) */
export function formNamesOf(responses: FormResponse[], key: string): string[] {
  const seen = new Map<string, string>();
  for (const r of responses)
    if (keyFor(r.jugador) === key) seen.set(playerKey(r.jugador), r.jugador.trim());
  return [...seen.values()];
}

// ─── Filtros de la ficha ──────────────────────────────────────────────────────

export interface HistoryFilters {
  desde: string;
  hasta: string;
  /** ids; vacío = todas */
  convocatorias: string[];
  tipoConvocatoria: "todos" | TipoConvocatoria;
  /** "todos" | "entreno" | "partido" | tipo concreto (REGENERATIVO…) */
  tipoSesion: string;
  soloConRespuesta: boolean;
}

export const DEFAULT_HISTORY_FILTERS: HistoryFilters = {
  desde: "",
  hasta: "",
  convocatorias: [],
  tipoConvocatoria: "todos",
  tipoSesion: "todos",
  soloConRespuesta: false,
};

export function filterHistory(rows: HistoryRow[], f: HistoryFilters): HistoryRow[] {
  return rows.filter((r) => {
    if (f.desde && r.date < f.desde) return false;
    if (f.hasta && r.date > f.hasta) return false;
    if (f.convocatorias.length && !f.convocatorias.includes(r.callUpId)) return false;
    if (f.tipoConvocatoria !== "todos" && callUpType(r.callUpName) !== f.tipoConvocatoria)
      return false;
    if (f.tipoSesion === "partido" && !r.isMatch) return false;
    if (f.tipoSesion === "entreno" && r.isMatch) return false;
    if (!["todos", "partido", "entreno"].includes(f.tipoSesion) && r.type !== f.tipoSesion)
      return false;
    if (f.soloConRespuesta && !r.hasResponse) return false;
    return true;
  });
}

// ─── Resúmenes ────────────────────────────────────────────────────────────────

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const nums = (v: (number | null)[]) =>
  v.filter((x): x is number => x !== null && Number.isFinite(x));

export interface HistorySummary {
  convocatorias: number;
  sesiones: number;
  conRespuesta: number;
  pctRespuesta: number | null;
  cargaTotal: number;
  cargaMedia: number | null;
  rpeMedio: number | null;
  fatigaMedia: number | null;
  minutosTotales: number;
  partidosConMinutos: number;
  minutosPorPartido: number | null;
  zFatigaMedio: number | null;
  zCargaMedio: number | null;
}

export function summarize(rows: HistoryRow[]): HistorySummary {
  const r = rows.filter((x) => x.hasResponse);
  const conMin = rows.filter((x) => x.minutos !== null);
  const minutosTotales = conMin.reduce((a, x) => a + (x.minutos ?? 0), 0);
  return {
    convocatorias: new Set(rows.map((x) => x.callUpId)).size,
    sesiones: rows.length,
    conRespuesta: r.length,
    pctRespuesta: rows.length ? (r.length / rows.length) * 100 : null,
    cargaTotal: r.reduce((a, x) => a + (x.carga ?? 0), 0),
    cargaMedia: mean(nums(r.map((x) => x.carga))),
    rpeMedio: mean(nums(r.map((x) => x.rpe))),
    fatigaMedia: mean(nums(r.map((x) => x.fatiga))),
    minutosTotales,
    partidosConMinutos: conMin.length,
    minutosPorPartido: conMin.length ? minutosTotales / conMin.length : null,
    zFatigaMedio: mean(nums(r.map((x) => x.zFatiga))),
    zCargaMedio: mean(nums(r.map((x) => x.zCarga))),
  };
}

export interface CallUpSummary extends HistorySummary {
  callUpId: string;
  callUpName: string;
  desde: string;
  hasta: string;
  formName: string;
}

export function byCallUp(rows: HistoryRow[], callUps: StoredCallUp[]): CallUpSummary[] {
  const ids = [...new Set(rows.map((r) => r.callUpId))];
  return ids
    .map((id) => {
      const rs = rows.filter((r) => r.callUpId === id);
      const c = callUps.find((x) => x.id === id);
      return {
        ...summarize(rs),
        callUpId: id,
        callUpName: rs[0].callUpName,
        desde: c?.startDate ?? rs[0].date,
        hasta: c?.endDate ?? rs[rs.length - 1].date,
        formName: rs.find((r) => r.hasResponse)?.formName ?? rs[0].formName,
      };
    })
    .sort((a, b) => a.desde.localeCompare(b.desde));
}

/** Serie de carga con ACWR (mismo cálculo que la ficha dentro de la convocatoria, sobre todo el histórico) */
export function withAcwr(rows: HistoryRow[]) {
  const done = rows.filter((r) => r.hasResponse);
  const acwr = calcACWRSeries(
    done.map((r) => ({ date: r.date, ua: r.carga ?? 0, id: r.sessionId })),
  );
  const map = new Map(acwr.map((a) => [a.id, a.acwr]));
  return rows.map((r) => ({ ...r, acwr: r.hasResponse ? (map.get(r.sessionId) ?? null) : null }));
}

export function historyToCsv(rows: HistoryRow[], jugador: string): string {
  const head = [
    "JUGADOR",
    "CONVOCATORIA",
    "FECHA",
    "TURNO",
    "TIPO",
    "DURACION",
    "RPE",
    "FATIGA",
    "CARGA (RPE x DURACION)",
    "MINUTOS JUGADOS",
    "CARGA (RPE x TIEMPO JUGADO)",
    "Z FATIGA",
    "Z CARGA",
  ];
  const n = (v: number | null, d = 2) =>
    v === null ? "" : String(+v.toFixed(d)).replace(".", ",");
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = rows.map((r) =>
    [
      jugador,
      r.callUpName,
      r.date,
      r.dayLabel,
      r.type,
      String(r.duration),
      n(r.rpe, 1),
      n(r.fatiga, 1),
      n(r.carga, 0),
      n(r.minutos),
      n(r.cargaJugada, 1),
      n(r.zFatiga),
      n(r.zCarga),
    ]
      .map((x) => esc(String(x)))
      .join(";"),
  );
  return "﻿" + [head.join(";"), ...lines].join("\n");
}

// ─── Primera carga: proponer fichas desde las respuestas ──────────────────────

export interface ProposedPlayer {
  name: string;
  aliases: string[];
  /** Respuestas de cada grafía */
  counts: Record<string, number>;
  position: StoredPlayer["position"];
  number: string;
  /** Grupo deducido (nombres parecidos): pide confirmación */
  merged: boolean;
}

const words = (s: string) => normalizeText(s).split(/[^a-z0-9]+/).filter(Boolean);
const sameWord = (x: string, y: string) =>
  x === y || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y));

/** Distancia de edición (para erratas: "REVILLOS" / "RIVILLOS") */
function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/**
 * ¿Pueden ser el mismo jugador? "DANI Z" ~ "DANI ZURDO", "GON" ~ "GON CASTEJÓN",
 * "REVILLOS" ~ "RIVILLOS". Es solo una sugerencia: la propuesta lo marca para confirmar.
 */
export function looksSame(a: string, b: string): boolean {
  if (playerKey(a) === playerKey(b)) return true;
  const wa = words(a);
  const wb = words(b);
  if (!wa.length || !wb.length) return false;
  const shares = wa.some((w) => w.length > 1 && wb.includes(w));
  if (shares && (wa.every((w) => wb.some((y) => sameWord(w, y))) || wb.every((w) => wa.some((y) => sameWord(w, y)))))
    return true;
  const ka = wa.join(" ");
  const kb = wb.join(" ");
  return Math.min(ka.length, kb.length) >= 6 && editDistance(ka, kb) <= 1;
}

export function proposePlayers(
  responses: FormResponse[],
  known: { name: string; position?: string; number?: number | string }[] = [],
): ProposedPlayer[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const r of responses) {
    const k = playerKey(r.jugador);
    if (!k) continue;
    const c = counts.get(k) ?? { name: r.jugador.trim(), n: 0 };
    c.n++;
    counts.set(k, c);
  }
  // Primero los nombres completos; un nombre suelto ("PABLO") solo se une si encaja con UNO
  const ordered = [...counts.values()].sort((a, b) => words(b.name).length - words(a.name).length || b.n - a.n);
  const groups: { name: string; n: number }[][] = [];
  for (const c of ordered) {
    const cand = groups.filter((g) => g.some((x) => looksSame(x.name, c.name)));
    if (cand.length === 1) cand[0].push(c);
    else groups.push([c]);
  }
  const POS = ["Portero", "Cierre", "Ala", "Pívot", "Universal"];
  return groups
    .map((g) => {
      // Nombre de la ficha: el más completo y, a igualdad, el más usado
      const main = [...g].sort((a, b) => words(b.name).length - words(a.name).length || b.n - a.n)[0];
      const knownMatches = known.filter((x) => looksSame(x.name, main.name));
      const k = knownMatches.length === 1 ? knownMatches[0] : undefined;
      return {
        name: main.name,
        aliases: g.filter((x) => x !== main).map((x) => x.name),
        counts: Object.fromEntries(g.map((x) => [x.name, x.n])),
        position: (k?.position && POS.includes(k.position) ? k.position : "") as StoredPlayer["position"],
        number: k?.number !== undefined ? String(k.number) : "",
        merged: g.length > 1,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Nombres del Form sin ficha (ni como nombre ni como alias) */
export function unregisteredNames(responses: FormResponse[]): { name: string; n: number }[] {
  const m = new Map<string, { name: string; n: number }>();
  for (const r of responses) {
    if (!r.jugador?.trim() || resolvePlayer(r.jugador)) continue;
    const k = playerKey(r.jugador);
    const c = m.get(k) ?? { name: r.jugador.trim(), n: 0 };
    c.n++;
    m.set(k, c);
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}

export { playerNames };
