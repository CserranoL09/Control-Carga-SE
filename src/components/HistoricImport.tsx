import { Fragment, useState } from "react";
import { toast } from "sonner";
import {
  buildHistoricProposal,
  toImportPayload,
  type HistCallUp,
  type HistoricProposal,
  type HistoricRaw,
  type MinutesFormat,
} from "@/lib/historico";
import {
  fetchAllData,
  fetchHistoricSheets,
  importHistoric,
  undoHistoricImport,
  type HistoricImportResult,
} from "@/lib/store";

const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y.slice(2)}`;
};

/**
 * Ajustes → Importar convocatorias históricas.
 * Lee el Excel (sin modificarlo), propone convocatorias finalizadas con sus sesiones
 * y minutos, y las da de alta en las pestañas de la app (Convocatorias, Sesiones, Minutos).
 */
export function HistoricImport() {
  const [loading, setLoading] = useState(false);
  const [raw, setRaw] = useState<HistoricRaw | null>(null);
  const [appData, setAppData] = useState<Parameters<typeof buildHistoricProposal>[1] | null>(null);
  const [formato, setFormato] = useState<MinutesFormat>("mmss");
  const [prop, setProp] = useState<HistoricProposal | null>(null);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [borrarHuerfanas, setBorrarHuerfanas] = useState(true);
  const [importing, setImporting] = useState(false);
  const [confirmImport, setConfirmImport] = useState(false);
  const [result, setResult] = useState<HistoricImportResult | null>(null);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [undoing, setUndoing] = useState(false);

  const build = (r: HistoricRaw, app: NonNullable<typeof appData>, f: MinutesFormat) => {
    const p = buildHistoricProposal(r, app, f);
    setProp(p);
    setSel(Object.fromEntries(p.convocatorias.map((c) => [c.id, !c.yaEnApp])));
  };

  const analizar = async () => {
    setLoading(true);
    setResult(null);
    setConfirmImport(false);
    try {
      const [r, d] = await Promise.all([fetchHistoricSheets(), fetchAllData({ fresh: true })]);
      const app = {
        callUps: d.callUps,
        sessions: d.sessions,
        minutes: d.minutes,
        responses: d.responses ?? [],
      };
      setRaw(r);
      setAppData(app);
      build(r, app, formato);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const cambiarFormato = (f: MinutesFormat) => {
    setFormato(f);
    if (raw && appData && prop) {
      // Conserva lo editado a mano (nombre, sede, fechas, duraciones)
      const editado = new Map(prop.convocatorias.map((c) => [c.id, c]));
      const p = buildHistoricProposal(raw, appData, f);
      p.convocatorias = p.convocatorias.map((c) => {
        const e = editado.get(c.id);
        return e
          ? {
              ...c,
              nombre: e.nombre,
              sede: e.sede,
              fechaInicio: e.fechaInicio,
              fechaFin: e.fechaFin,
              sesiones: e.sesiones,
            }
          : c;
      });
      setProp(p);
    }
  };

  const edit = (id: string, patch: Partial<HistCallUp>) =>
    setProp(
      (p) =>
        p && {
          ...p,
          convocatorias: p.convocatorias.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        },
    );

  const editDur = (cid: string, sid: string, dur: number) =>
    setProp(
      (p) =>
        p && {
          ...p,
          convocatorias: p.convocatorias.map((c) =>
            c.id === cid
              ? {
                  ...c,
                  sesiones: c.sesiones.map((s) => (s.id === sid ? { ...s, duracion: dur } : s)),
                }
              : c,
          ),
        },
    );

  const elegidas = prop?.convocatorias.filter((c) => sel[c.id] && !c.yaEnApp) ?? [];
  const errores = elegidas.flatMap((c) => {
    const e: string[] = [];
    if (!c.nombre.trim()) e.push(`Convocatoria ${c.num}: falta el nombre`);
    if (!c.fechaInicio || !c.fechaFin || c.fechaInicio > c.fechaFin)
      e.push(`Convocatoria ${c.num}: fechas no válidas`);
    return e;
  });
  const sinDuracion = elegidas.reduce(
    (n, c) => n + c.sesiones.filter((s) => !s.existente && !s.duracion).length,
    0,
  );
  const huerfanas = prop?.huerfanas ?? [];

  const importar = async () => {
    if (!prop) return;
    setImporting(true);
    try {
      const payload = toImportPayload(elegidas, borrarHuerfanas ? huerfanas.map((h) => h.id) : []);
      const r = await importHistoric(payload);
      setResult(r);
      setConfirmImport(false);
      toast.success(`Importadas ${elegidas.length} convocatorias`);
      // Vuelve a analizar: las importadas aparecen ya como "en la app"
      const d = await fetchAllData({ fresh: true });
      const app = {
        callUps: d.callUps,
        sessions: d.sessions,
        minutes: d.minutes,
        responses: d.responses ?? [],
      };
      setAppData(app);
      if (raw) build(raw, app, formato);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const deshacer = async () => {
    setUndoing(true);
    try {
      const r = await undoHistoricImport();
      toast.success(
        `Deshecho: ${r.convocatorias} convocatorias, ${r.sesiones} sesiones y ${r.minutos} filas de minutos borradas`,
      );
      setConfirmUndo(false);
      setResult(null);
      if (raw) {
        const d = await fetchAllData({ fresh: true });
        const app = {
          callUps: d.callUps,
          sessions: d.sessions,
          minutes: d.minutes,
          responses: d.responses ?? [],
        };
        setAppData(app);
        build(raw, app, formato);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setUndoing(false);
    }
  };

  return (
    <div className="rounded-lg border bg-card p-5 space-y-4" data-testid="historic-import">
      <div>
        <h3 className="text-sm font-medium">Importar convocatorias históricas</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Lee las hojas CONTROL DE FATIGA, BBDD PARTIDOS y BBDD FATIGA-CARGA (no se modifican) y da
          de alta las convocatorias ya finalizadas con sus sesiones y minutos de partido. Las
          respuestas del formulario no se tocan: se enlazan solas por fecha.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={analizar}
          disabled={loading || importing}
          className="px-3 py-1.5 rounded-md text-sm font-medium bg-primary text-primary-foreground disabled:opacity-50"
        >
          {loading ? "Analizando…" : prop ? "Volver a analizar" : "Analizar el Excel"}
        </button>
        {prop && (
          <label className="text-xs flex items-center gap-2">
            Minutos del Excel:
            <select
              value={formato}
              onChange={(e) => cambiarFormato(e.target.value as MinutesFormat)}
              className="border rounded px-1.5 py-1 bg-background text-xs"
            >
              <option value="mmss">minutos.segundos (14.30 = 14 min 30 s)</option>
              <option value="decimal">decimales, como BBDD FATIGA-CARGA (14.30 = 14,3 min)</option>
            </select>
          </label>
        )}
      </div>

      {prop && (
        <>
          {prop.avisos.map((a) => (
            <p key={a} className="text-xs rounded bg-amber-50 text-amber-800 px-2 py-1">
              {a}
            </p>
          ))}

          <div className="overflow-x-auto border rounded-md">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-left">
                <tr>
                  <th className="p-2 w-6" />
                  <th className="p-2">Convocatoria</th>
                  <th className="p-2">Fechas</th>
                  <th className="p-2 text-right">Sesiones</th>
                  <th className="p-2 text-right">Minutos</th>
                  <th className="p-2 text-right">Respuestas</th>
                </tr>
              </thead>
              <tbody>
                {prop.convocatorias.map((c) => {
                  const off = !!c.yaEnApp;
                  return (
                    <Fragment key={c.id}>
                      <tr className={`border-t align-top ${off ? "opacity-50" : ""}`}>
                        <td className="p-2">
                          <input
                            type="checkbox"
                            aria-label={`Importar convocatoria ${c.num}`}
                            checked={!!sel[c.id] && !off}
                            disabled={off}
                            onChange={(e) => setSel((s) => ({ ...s, [c.id]: e.target.checked }))}
                          />
                        </td>
                        <td className="p-2 space-y-1 min-w-[260px]">
                          <input
                            value={c.nombre}
                            disabled={off}
                            onChange={(e) => edit(c.id, { nombre: e.target.value })}
                            className="w-full border rounded px-1.5 py-1 bg-background"
                          />
                          <input
                            value={c.sede}
                            disabled={off}
                            placeholder="Sede"
                            onChange={(e) => edit(c.id, { sede: e.target.value })}
                            className="w-full border rounded px-1.5 py-1 bg-background"
                          />
                          {off && (
                            <div className="text-muted-foreground">
                              Ya está en la app: {c.yaEnApp}
                            </div>
                          )}
                          {c.partidos.length > 0 && (
                            <div className="text-muted-foreground">
                              Partidos:{" "}
                              {c.partidos
                                .map((p) => `${fmtDate(p.fecha)}${p.rival ? " " + p.rival : ""}`)
                                .join(" · ")}
                            </div>
                          )}
                          {c.avisos.map((a) => (
                            <div key={a} className="text-amber-700">
                              ⚠ {a}
                            </div>
                          ))}
                          <button
                            className="text-primary underline"
                            onClick={() => setOpen((o) => ({ ...o, [c.id]: !o[c.id] }))}
                          >
                            {open[c.id] ? "Ocultar sesiones" : "Ver sesiones y duraciones"}
                          </button>
                        </td>
                        <td className="p-2 space-y-1 whitespace-nowrap">
                          <input
                            type="date"
                            value={c.fechaInicio}
                            disabled={off}
                            onChange={(e) => edit(c.id, { fechaInicio: e.target.value })}
                            className="border rounded px-1 py-0.5 bg-background"
                          />
                          <br />
                          <input
                            type="date"
                            value={c.fechaFin}
                            disabled={off}
                            onChange={(e) => edit(c.id, { fechaFin: e.target.value })}
                            className="border rounded px-1 py-0.5 bg-background"
                          />
                        </td>
                        <td className="p-2 text-right tabular-nums">{c.sesiones.length}</td>
                        <td className="p-2 text-right tabular-nums">{c.minutos.length}</td>
                        <td className="p-2 text-right tabular-nums whitespace-nowrap">
                          {c.respuestas} · {c.jugadores} jug.
                        </td>
                      </tr>
                      {open[c.id] && (
                        <tr className="border-t bg-muted/20">
                          <td />
                          <td colSpan={5} className="p-2">
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-1">
                              {c.sesiones.map((s) => (
                                <label key={s.id} className="flex items-center gap-1">
                                  <span className="w-28 truncate">
                                    {fmtDate(s.fecha)} {s.diaLabel} {s.tipo}
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={300}
                                    value={s.duracion}
                                    disabled={off || s.existente}
                                    aria-label={`Duración ${s.fecha} ${s.diaLabel}`}
                                    onChange={(e) =>
                                      editDur(c.id, s.id, Math.max(0, Number(e.target.value) || 0))
                                    }
                                    className={`w-14 border rounded px-1 py-0.5 bg-background text-right ${
                                      !s.duracion ? "border-amber-500" : ""
                                    }`}
                                  />
                                  <span className="text-muted-foreground">min</span>
                                </label>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {huerfanas.length > 0 && (
            <div className="text-xs space-y-1">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={borrarHuerfanas}
                  onChange={(e) => setBorrarHuerfanas(e.target.checked)}
                />
                Borrar {huerfanas.length} sesiones sin convocatoria (su convocatoria se borró y no
                se ven en la app)
              </label>
              <p className="text-muted-foreground pl-6">
                {huerfanas
                  .map((h) => `${fmtDate(h.fecha)} ${h.diaLabel} ${h.tipo} ${h.duracion} min`)
                  .join(" · ")}
              </p>
            </div>
          )}

          {errores.map((e) => (
            <p key={e} className="text-xs text-red-700">
              {e}
            </p>
          ))}

          <div className="flex flex-wrap items-center gap-3">
            {!confirmImport ? (
              <button
                onClick={() => setConfirmImport(true)}
                disabled={!elegidas.length || errores.length > 0 || importing}
                className="px-3 py-1.5 rounded-md text-sm font-medium bg-primary text-primary-foreground disabled:opacity-50"
              >
                Importar {elegidas.length} convocatorias
              </button>
            ) : (
              <>
                <span className="text-xs">
                  Se crearán {elegidas.length} convocatorias,{" "}
                  {elegidas.reduce((n, c) => n + c.sesiones.filter((s) => !s.existente).length, 0)}{" "}
                  sesiones y {elegidas.reduce((n, c) => n + c.minutos.length, 0)} filas de minutos
                  {borrarHuerfanas && huerfanas.length
                    ? `, y se borrarán ${huerfanas.length} sesiones sin convocatoria`
                    : ""}
                  .{sinDuracion ? ` ${sinDuracion} sesiones van con 0 minutos.` : ""}
                </span>
                <button
                  onClick={importar}
                  disabled={importing}
                  className="px-3 py-1.5 rounded-md text-sm font-medium bg-primary text-primary-foreground disabled:opacity-50"
                >
                  {importing ? "Importando…" : "Confirmar importación"}
                </button>
                <button onClick={() => setConfirmImport(false)} className="text-xs underline">
                  Cancelar
                </button>
              </>
            )}
          </div>

          {result && (
            <p
              className="text-xs rounded bg-green-50 text-green-800 px-2 py-1"
              data-testid="historic-result"
            >
              Hecho: {result.convocatorias.creadas} convocatorias creadas (
              {result.convocatorias.actualizadas} actualizadas), {result.sesiones.creadas} sesiones,{" "}
              {result.minutos.creadas} filas de minutos
              {result.borradas ? ` y ${result.borradas} sesiones sin convocatoria borradas` : ""}.
            </p>
          )}
        </>
      )}

      <div className="border-t pt-3 flex flex-wrap items-center gap-3">
        {!confirmUndo ? (
          <button
            onClick={() => setConfirmUndo(true)}
            className="text-xs underline text-muted-foreground"
          >
            Deshacer importación…
          </button>
        ) : (
          <>
            <span className="text-xs">
              Se borrarán solo las convocatorias, sesiones y minutos creados por la importación. Lo
              demás no se toca (las sesiones sin convocatoria borradas no vuelven).
            </span>
            <button
              onClick={deshacer}
              disabled={undoing}
              className="px-3 py-1.5 rounded-md text-xs font-medium bg-red-600 text-white disabled:opacity-50"
            >
              {undoing ? "Deshaciendo…" : "Sí, deshacer"}
            </button>
            <button onClick={() => setConfirmUndo(false)} className="text-xs underline">
              Cancelar
            </button>
          </>
        )}
      </div>
    </div>
  );
}
