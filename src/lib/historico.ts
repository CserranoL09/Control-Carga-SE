/**
 * Importar convocatorias históricas desde el Excel (Ajustes → Importar convocatorias).
 *
 * Fuentes (el Apps Script las devuelve con ?solo=historico; no se modifican):
 * - CONTROL DE FATIGA: un bloque por convocatoria ("CONVOCATORIA n …") con fecha
 *   (+ M / M-T / T), tipo de sesión y la fila "TIEMPO SESIÓN (min)".
 * - BBDD FATIGA-CARGA: minutos jugados por jugador en cada PARTIDO (TIEMPO SESIÓN).
 * - BBDD PARTIDOS: rival, tipo de partido y minutos (TIEMPO_JUEGO) hasta sep-2025.
 * Los minutos vienen como minutos.segundos (14.3 = 14 min 30 s).
 */
import type { FormResponse } from "./sheets-service";
import type { StoredCallUp, StoredMinutes, StoredSession } from "./store";

type Cell = string | number | boolean | null | undefined;
export interface HistoricRaw {
  control: Cell[][] | null;
  partidos: Cell[][] | null;
  bbdd: Cell[][] | null;
}

export interface HistSession {
  id: string;
  fecha: string;
  diaLabel: string;
  tipo: string;
  duracion: number;
  /** Ya está en la pestaña Sesiones (no se crea de nuevo) */
  existente?: boolean;
}

export interface HistMinute {
  id: string;
  sesionId: string;
  fecha: string;
  jugador: string;
  minutos: number;
}

export interface HistCallUp {
  num: number;
  id: string;
  nombre: string;
  fechaInicio: string;
  fechaFin: string;
  sede: string;
  sesiones: HistSession[];
  partidos: { fecha: string; rival?: string; tipo?: string }[];
  minutos: HistMinute[];
  respuestas: number;
  jugadores: number;
  avisos: string[];
  /** Ya hay una convocatoria en la app en esas fechas: no se importa */
  yaEnApp?: string;
  /** Reutiliza el id de una convocatoria borrada cuyas sesiones siguen en la hoja */
  reusaId?: boolean;
}

export interface OrphanSession {
  id: string;
  convocatoriaId: string;
  fecha: string;
  diaLabel: string;
  tipo: string;
  duracion: number;
}

export interface HistoricProposal {
  convocatorias: HistCallUp[];
  /** Sesiones sin convocatoria que no se reutilizan: se proponen para borrar */
  huerfanas: OrphanSession[];
  avisos: string[];
}

/** Cómo leer los minutos del Excel: 14.3 = 14:30 (mmss) o 14,3 min (decimal, como BBDD FATIGA-CARGA) */
export type MinutesFormat = "mmss" | "decimal";

/** Filas de resumen del Excel que no son jugadores */
const NO_JUGADOR = new Set(["PROMEDIO", "MEDIA", "TOTAL", "SUMA"]);

export const HIST_MARK = "[importado del Excel]";

// ─── Utilidades ──────────────────────────────────────────────────────────────

export const normName = (s: string) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

const pad = (n: number) => String(n).padStart(2, "0");

/** Fecha del Excel → { iso, label, fixed } ("0025-04-08" → 2025, "4/11/2024 M" → M) */
export function parseExcelDate(v: Cell): { iso: string; label: string; fixed: boolean } | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim();
  let y: number, m: number, d: number;
  let label = "";
  let mt = s.match(/^(\d{1,4})-(\d{1,2})-(\d{1,2})/);
  if (mt) {
    [y, m, d] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
    label = s.slice(mt[0].length).trim();
  } else if ((mt = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(.*))?$/))) {
    [d, m, y] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
    label = (mt[4] ?? "").trim();
  } else return null;
  const fixed = y < 100;
  if (fixed) y += 2000;
  if (!m || !d || m > 12 || d > 31) return null;
  return { iso: `${y}-${pad(m)}-${pad(d)}`, label: label.toUpperCase(), fixed };
}

/** minutos.segundos → minutos decimales (14.3 → 14,5). null si no es válido */
export function mmssToMinutes(
  v: Cell,
  formato: MinutesFormat = "mmss",
): { min: number; dudoso: boolean } | null {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return null;
  if (formato === "decimal") return { min: Math.round(n * 100) / 100, dudoso: false };
  const entero = Math.floor(n);
  const seg = Math.round((n - entero) * 100);
  if (seg >= 60) return { min: Math.round(n * 100) / 100, dudoso: true }; // no puede ser mm.ss
  return { min: Math.round((entero + seg / 60) * 100) / 100, dudoso: false };
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());

const MESES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

function tipoPartido(t?: string) {
  const u = normName(t ?? "");
  if (u.includes("CLASIFICACION") && u.includes("EURO")) return "Clasificación EURO 26";
  if (u.includes("AMISTOSO")) return "Amistosos";
  return t ? titleCase(String(t).replace(/_/g, " ")) : "";
}

// ─── Propuesta ───────────────────────────────────────────────────────────────

export function buildHistoricProposal(
  raw: HistoricRaw,
  app: {
    callUps: StoredCallUp[];
    sessions: StoredSession[];
    minutes: StoredMinutes[];
    responses: FormResponse[];
  },
  formato: MinutesFormat = "mmss",
): HistoricProposal {
  const avisos: string[] = [];
  const rows = raw.control ?? [];
  if (!rows.length) avisos.push("No se encontró la hoja CONTROL DE FATIGA.");

  // Respuestas por fecha
  const resp = new Map<string, FormResponse[]>();
  for (const r of app.responses) resp.set(r.fecha, [...(resp.get(r.fecha) ?? []), r]);

  // Partidos (BBDD PARTIDOS): rival, tipo y minutos por fecha
  type PartidoInfo = { rival?: string; tipo?: string; minutos: Map<string, Cell> };
  const partidos = new Map<string, PartidoInfo>();
  for (const r of (raw.partidos ?? []).slice(1)) {
    const f = parseExcelDate(r[1]);
    if (!f) continue;
    const p: PartidoInfo = partidos.get(f.iso) ?? { minutos: new Map() };
    p.rival = r[6] ? String(r[6]) : p.rival;
    p.tipo = r[4] ? String(r[4]) : p.tipo;
    if (r[15] && mmssToMinutes(r[17])) p.minutos.set(String(r[15]).trim(), r[17]);
    partidos.set(f.iso, p);
  }

  // Minutos de partido de BBDD FATIGA-CARGA (por fecha)
  const bbddMin = new Map<string, Map<string, Cell>>();
  let fixedYears = 0;
  for (const r of (raw.bbdd ?? []).slice(1)) {
    const f = parseExcelDate(r[0]);
    if (!f) continue;
    if (f.fixed) fixedYears++;
    if (normName(String(r[1] ?? "")) !== "PARTIDO" || !r[2] || !mmssToMinutes(r[4])) continue;
    const m = bbddMin.get(f.iso) ?? new Map<string, Cell>();
    m.set(String(r[2]).trim(), r[4]);
    bbddMin.set(f.iso, m);
  }
  if (fixedYears)
    avisos.push(
      `${fixedYears} filas de BBDD FATIGA-CARGA tienen el año mal escrito ("0025", "0026"); se leen como 2025 y 2026 (el Excel no se modifica).`,
    );

  // Sesiones huérfanas (su convocatoria ya no existe)
  const appIds = new Set(app.callUps.map((c) => c.id));
  const orphans = app.sessions.filter((s) => !appIds.has(s.callUpId));
  const reused = new Set<string>();

  const header = rows[1] ?? [];
  const starts: number[] = [];
  header.forEach((h, j) => {
    if (typeof h === "string" && /CONVOCATORIA/i.test(h)) starts.push(j);
  });

  const convocatorias: HistCallUp[] = [];
  starts.forEach((j, k) => {
    const end = k + 1 < starts.length ? starts[k + 1] : header.length;
    const title = String(header[j]).trim();
    const num = Number(title.match(/\d+/)?.[0] ?? k + 1);
    const extra = title.replace(/CONVOCATORIA\s*\d*/i, "").trim();
    let trow = -1;
    for (let i = 6; i < rows.length; i++) {
      const v = rows[i]?.[j];
      if (typeof v === "string" && /TIEMPO/i.test(v)) {
        trow = i;
        break;
      }
    }
    const avisosC: string[] = [];
    const sesiones: HistSession[] = [];
    const seen = new Set<string>();
    for (let c = j + 1; c < end; c++) {
      const f = parseExcelDate(rows[3]?.[c]);
      if (!f) continue;
      const tipo = String(rows[5]?.[c] ?? "")
        .trim()
        .toUpperCase();
      if (!tipo || tipo === "LIBRE") continue;
      const label = f.label;
      const key = `${f.iso}|${label}`;
      if (seen.has(key)) {
        avisosC.push(`Sesión repetida en el Excel: ${f.iso} ${label} (se importa una).`);
        continue;
      }
      seen.add(key);
      const durRaw = trow >= 0 ? rows[trow]?.[c] : null;
      const duracion = typeof durRaw === "number" && durRaw > 0 ? Math.round(durRaw) : 0;
      if (!duracion) avisosC.push(`Sin duración: ${f.iso}${label ? " " + label : ""} (${tipo}).`);
      sesiones.push({
        id: `hist-s${pad(num)}-${f.iso.replace(/-/g, "")}${label ? "-" + label : ""}`,
        fecha: f.iso,
        diaLabel: label,
        tipo,
        duracion,
      });
    }
    if (!sesiones.length) return;
    sesiones.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.diaLabel.localeCompare(b.diaLabel));
    const fechaInicio = sesiones[0].fecha;
    const fechaFin = sesiones[sesiones.length - 1].fecha;

    // ¿Ya está en la app?
    const enApp = app.callUps.find((c) => c.startDate <= fechaFin && c.endDate >= fechaInicio);

    // ¿Sesiones huérfanas de una convocatoria borrada en estas fechas? → reutilizar su id
    const huerf = orphans.filter((o) => o.date >= fechaInicio && o.date <= fechaFin);
    const huerfIds = [...new Set(huerf.map((o) => o.callUpId))];
    let id = `hist-c${pad(num)}`;
    let reusaId = false;
    if (!enApp && huerfIds.length === 1) {
      const coinciden = huerf.filter((o) =>
        sesiones.some((s) => s.fecha === o.date && s.diaLabel === (o.dayLabel || "").toUpperCase()),
      );
      if (coinciden.length === huerf.length) {
        id = huerfIds[0];
        reusaId = true;
        reused.add(id);
        for (const s of sesiones) {
          const o = huerf.find(
            (x) => x.date === s.fecha && (x.dayLabel || "").toUpperCase() === s.diaLabel,
          );
          if (o) {
            s.id = o.id;
            s.existente = true;
          }
        }
        avisosC.push(
          `Sus ${huerf.length} sesiones ya estaban en la hoja (la convocatoria se borró): se recupera con el mismo identificador.`,
        );
      }
    }

    // Partidos, rivales y minutos
    const partidosC = sesiones
      .filter((s) => s.tipo === "PARTIDO")
      .map((s) => ({
        fecha: s.fecha,
        rival: partidos.get(s.fecha)?.rival,
        tipo: partidos.get(s.fecha)?.tipo,
      }));
    const minutos: HistMinute[] = [];
    let dudosos = 0;
    let largos = 0;
    for (const s of sesiones.filter((x) => x.tipo === "PARTIDO")) {
      // BBDD FATIGA-CARGA primero; BBDD PARTIDOS completa a quien falte (p. ej. porteros)
      const fuente = new Map<string, Cell>();
      for (const src of [bbddMin.get(s.fecha), partidos.get(s.fecha)?.minutos])
        for (const [j, v] of src ?? []) {
          if (NO_JUGADOR.has(normName(j))) continue;
          if (![...fuente.keys()].some((k) => normName(k) === normName(j))) fuente.set(j, v);
        }
      if (!fuente.size) {
        avisosC.push(`Partido del ${s.fecha}: sin minutos por jugador en el Excel.`);
        continue;
      }
      for (const [jugador, v] of fuente) {
        const m = mmssToMinutes(v, formato);
        if (!m) continue;
        if (m.dudoso) dudosos++;
        if (m.min > 45) largos++;
        minutos.push({
          id: `hist-m-${s.id}-${normName(jugador).replace(/[^A-Z0-9]+/g, "_")}`,
          sesionId: s.id,
          fecha: s.fecha,
          jugador,
          minutos: m.min,
        });
      }
    }
    // Jugadores que respondieron el formulario ese día pero no tienen minutos
    for (const s of sesiones.filter((x) => x.tipo === "PARTIDO")) {
      const sinMin = [
        ...new Set(
          (resp.get(s.fecha) ?? [])
            .map((r) => r.jugador.trim())
            .filter(
              (j) =>
                !minutos.some((m) => m.sesionId === s.id && normName(m.jugador) === normName(j)),
            ),
        ),
      ];
      if (sinMin.length && minutos.some((m) => m.sesionId === s.id))
        avisosC.push(
          `Partido del ${s.fecha}: sin minutos para ${sinMin.join(", ")} (la app usará la duración completa hasta que los introduzcas).`,
        );
    }
    if (largos) avisosC.push(`${largos} jugadores con más de 45 minutos de partido: revísalos.`);
    if (dudosos)
      avisosC.push(`${dudosos} minutos con segundos ≥ 60: se leen como minutos con decimales.`);

    // Respuestas del Form en esas fechas
    const dias = [...new Set(sesiones.map((s) => s.fecha))];
    const rs = dias.flatMap((d) => resp.get(d) ?? []);
    const sinResp = dias.filter((d) => !resp.get(d)?.length);
    if (sinResp.length) avisosC.push(`Días sin respuestas del formulario: ${sinResp.join(", ")}.`);

    // Nombre
    const anyo = fechaFin.slice(0, 4);
    let sufijo: string;
    if (/EUROCOPA/i.test(extra)) sufijo = `Eurocopa ${anyo}`;
    else if (extra) sufijo = titleCase(extra);
    else {
      const tipos = [...new Set(partidosC.map((p) => tipoPartido(p.tipo)).filter(Boolean))];
      const rivales = [
        ...new Set(
          partidosC
            .map((p) => p.rival)
            .filter((r): r is string => !!r && normName(r) !== "ESPANA")
            .map(titleCase),
        ),
      ];
      if (tipos.length === 1)
        sufijo = tipos[0] + (rivales.length ? ` (${rivales.join(", ")})` : "");
      else sufijo = `${MESES[Number(fechaInicio.slice(5, 7)) - 1]} ${fechaInicio.slice(0, 4)}`;
    }

    convocatorias.push({
      num,
      id,
      nombre: `Convocatoria ${num} — ${sufijo}`,
      fechaInicio,
      fechaFin,
      sede: "",
      sesiones,
      partidos: partidosC,
      minutos,
      respuestas: rs.length,
      jugadores: new Set(rs.map((r) => normName(r.jugador))).size,
      avisos: avisosC,
      yaEnApp: enApp?.name,
      reusaId,
    });
  });

  const huerfanas: OrphanSession[] = orphans
    .filter((o) => !reused.has(o.callUpId))
    .map((o) => ({
      id: o.id,
      convocatoriaId: o.callUpId,
      fecha: o.date,
      diaLabel: o.dayLabel,
      tipo: o.type,
      duracion: o.duration,
    }));

  return { convocatorias, huerfanas, avisos };
}

/** Datos que se envían al Apps Script (entity "historico", action "importar") */
export function toImportPayload(selected: HistCallUp[], borrarSesiones: string[]) {
  return {
    convocatorias: selected.map((c) => ({
      id: c.id,
      nombre: c.nombre.trim(),
      fechaInicio: c.fechaInicio,
      fechaFin: c.fechaFin,
      sede: c.sede.trim(),
      estado: "Finalizada",
      notas: HIST_MARK,
    })),
    sesiones: selected.flatMap((c) =>
      c.sesiones
        .filter((s) => !s.existente)
        .map((s) => ({
          id: s.id,
          convocatoriaId: c.id,
          fecha: s.fecha,
          diaLabel: s.diaLabel,
          tipo: s.tipo,
          duracion: s.duracion,
        })),
    ),
    minutos: selected.flatMap((c) =>
      c.minutos.map((m) => ({
        id: m.id,
        convocatoriaId: c.id,
        sesionId: m.sesionId,
        fecha: m.fecha,
        jugador: m.jugador,
        minutos: m.minutos,
      })),
    ),
    borrarSesiones,
  };
}
