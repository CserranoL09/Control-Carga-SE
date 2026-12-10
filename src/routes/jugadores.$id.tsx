import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, FileDown, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppLayout } from "@/components/AppLayout";
import { MetricCard } from "@/components/MetricCard";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { CallUpMultiSelect } from "@/components/players/CallUpMultiSelect";
import { usePlayersData } from "@/hooks/usePlayersData";
import { TIPO_LABEL } from "@/lib/callup-filters";
import {
  DEFAULT_HISTORY_FILTERS,
  byCallUp,
  filterHistory,
  formNamesOf,
  historyToCsv,
  keyFor,
  summarize,
  withAcwr,
  type HistoryFilters,
} from "@/lib/player-history";
import { playerKey, resolvePlayer, usePlayerRegistry } from "@/lib/player-registry";
import { getLoadThresholds } from "@/lib/store";
import { statusColor, uaStatus } from "@/lib/metrics";
import { exportElementToPdf } from "@/lib/pdf-export";
import { useConnection } from "@/lib/offline";

const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--popover-foreground)",
};

/** Un color por convocatoria (se repiten a partir de la 10ª) */
const PALETTE = [
  "#60a5fa",
  "#f59e0b",
  "#34d399",
  "#f472b6",
  "#a78bfa",
  "#fb923c",
  "#22d3ee",
  "#facc15",
  "#4ade80",
  "#e879f9",
];

const fmt = (v: number | null | undefined, d = 0) =>
  v === null || v === undefined || !Number.isFinite(v)
    ? "—"
    : v.toLocaleString("es-ES", { maximumFractionDigits: d, minimumFractionDigits: d });
const fmtDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

function safeDecode(v: string) {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

function age(birth: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null;
  const b = new Date(birth + "T00:00:00");
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate()))
    a--;
  return a;
}

export default function JugadorFicha() {
  const { id = "" } = useParams<{ id: string }>();
  usePlayerRegistry();
  const { online } = useConnection();
  const { callUps, responses, history, loading } = usePlayersData();
  const requested = safeDecode(id);
  const ficha = resolvePlayer(requested);
  const key = ficha ? `id:${ficha.id}` : keyFor(requested);
  const name = ficha?.name ?? requested;
  const allRows = useMemo(() => history.get(key) ?? [], [history, key]);
  const grafias = useMemo(() => formNamesOf(responses, key), [responses, key]);

  const [f, setF] = useState<HistoryFilters>(DEFAULT_HISTORY_FILTERS);
  const set = (patch: Partial<HistoryFilters>) => setF((x) => ({ ...x, ...patch }));
  const filtered = f !== DEFAULT_HISTORY_FILTERS;
  const [editing, setEditing] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    document.title = `${name} · Jugadores · SE-FS Load`;
  }, [name]);

  const rows = useMemo(() => withAcwr(filterHistory(allRows, f)), [allRows, f]);
  const sum = useMemo(() => summarize(rows), [rows]);
  const porConv = useMemo(() => byCallUp(rows, callUps), [rows, callUps]);
  const playerCallUps = useMemo(
    () => callUps.filter((c) => allRows.some((r) => r.callUpId === c.id)),
    [callUps, allRows],
  );
  const color = useMemo(() => {
    const ids = [...new Set(allRows.map((r) => r.callUpId))];
    return (cid: string) => PALETTE[Math.max(0, ids.indexOf(cid)) % PALETTE.length];
  }, [allRows]);
  const tiposSesion = useMemo(() => [...new Set(allRows.map((r) => r.type))].sort(), [allRows]);
  const { optimo, moderado } = getLoadThresholds();

  const serie = rows
    .filter((r) => r.hasResponse || !f.soloConRespuesta)
    .map((r) => ({
      label: `${fmtDate(r.date)}${r.dayLabel ? " " + r.dayLabel : ""}`,
      carga: r.carga,
      acwr: r.acwr,
      fatiga: r.fatiga,
      zFatiga: r.zFatiga === null ? null : +r.zFatiga.toFixed(2),
      conv: r.callUpName,
      cid: r.callUpId,
      tipo: r.type,
    }));
  const barras = porConv.map((c) => ({
    name: c.callUpName.split(" — ")[0],
    full: c.callUpName,
    cid: c.callUpId,
    cargaMedia: c.cargaMedia === null ? 0 : Math.round(c.cargaMedia),
    minutos: +c.minutosTotales.toFixed(1),
  }));

  function exportCsv() {
    const blob = new Blob(
      [
        historyToCsv(
          rows.filter((r) => r.hasResponse),
          name,
        ),
      ],
      { type: "text/csv;charset=utf-8" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Historico_${name.replace(/\s+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function exportPdf() {
    const el = document.getElementById("ficha-jugador");
    if (!el) return;
    setExporting(true);
    try {
      // Sin botones ni filtros y con la tabla entera (se pinta antes de capturar)
      await new Promise((r) => setTimeout(r, 80));
      await exportElementToPdf(el, `Historico_${name.replace(/\s+/g, "_")}.pdf`);
      toast.success("Informe PDF descargado");
    } catch (e) {
      console.error(e);
      toast.error("No se pudo generar el PDF");
    } finally {
      setExporting(false);
    }
  }

  if (loading)
    return (
      <AppLayout>
        <div className="py-20 text-center text-sm text-muted-foreground">
          Cargando el histórico del jugador…
        </div>
      </AppLayout>
    );

  if (!ficha && !allRows.length)
    return (
      <AppLayout>
        <div className="p-10 text-muted-foreground space-y-3">
          <p>No se encontró el jugador "{requested}".</p>
          <Link to="/jugadores" className="underline">
            Volver a Jugadores
          </Link>
        </div>
      </AppLayout>
    );

  const edad = ficha ? age(ficha.birthDate) : null;
  const alias = grafias.filter((g) => playerKey(g) !== playerKey(name));

  return (
    <AppLayout>
      <div className="px-4 sm:px-8 py-6 space-y-5">
        <Link
          to="/jugadores"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          <ArrowLeft className="size-3" /> Jugadores
        </Link>

        <div id="ficha-jugador" className={`space-y-5 bg-background ${exporting ? "p-6" : ""}`}>
          {/* Cabecera */}
          <div className="flex flex-wrap items-center gap-4" data-pdf-keep>
            <PlayerAvatar name={name} size={88} />
            <div className="flex-1 min-w-[200px]">
              <h1 className="text-2xl font-semibold tracking-tight">
                {ficha?.number && (
                  <span className="text-muted-foreground tabular-nums mr-2">{ficha.number}</span>
                )}
                {name}
              </h1>
              <p className="text-sm text-muted-foreground">
                {[
                  ficha?.position,
                  ficha?.club,
                  edad !== null ? `${edad} años` : null,
                  ficha && !ficha.active ? "Inactivo" : null,
                ]
                  .filter(Boolean)
                  .join(" · ") ||
                  (ficha ? "" : "Sin ficha: créala en Jugadores para añadir foto y datos")}
              </p>
              {alias.length > 0 && (
                <p className="text-xs text-muted-foreground mt-0.5">
                  En el formulario también: {alias.join(", ")}
                </p>
              )}
            </div>
            <div className={`flex flex-wrap gap-2 ${exporting ? "hidden" : ""}`}>
              {ficha && (
                <button
                  onClick={() => setEditing(true)}
                  disabled={!online}
                  className="h-9 px-3 rounded-md border text-sm flex items-center gap-1.5 hover:bg-muted disabled:opacity-50"
                >
                  <Pencil className="size-3.5" /> Editar
                </button>
              )}
              <button
                onClick={exportCsv}
                className="h-9 px-3 rounded-md border text-sm flex items-center gap-1.5 hover:bg-muted"
              >
                <Download className="size-3.5" /> CSV
              </button>
              <button
                onClick={() => void exportPdf()}
                disabled={exporting}
                className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-medium flex items-center gap-1.5 disabled:opacity-60"
              >
                {exporting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <FileDown className="size-3.5" />
                )}{" "}
                Informe PDF
              </button>
            </div>
          </div>

          {/* Filtros */}
          <div
            className={`flex flex-wrap items-center gap-2 text-sm ${exporting ? "hidden" : ""}`}
            role="search"
            aria-label="Filtrar el histórico"
          >
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              Desde
              <input
                type="date"
                aria-label="Desde"
                value={f.desde}
                onChange={(e) => set({ desde: e.target.value })}
                className="h-9 rounded-lg border bg-background px-2 text-sm text-foreground"
              />
            </label>
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              Hasta
              <input
                type="date"
                aria-label="Hasta"
                value={f.hasta}
                onChange={(e) => set({ hasta: e.target.value })}
                className="h-9 rounded-lg border bg-background px-2 text-sm text-foreground"
              />
            </label>
            <CallUpMultiSelect
              callUps={playerCallUps}
              value={f.convocatorias}
              onChange={(v) => set({ convocatorias: v })}
            />
            <select
              aria-label="Tipo de convocatoria"
              value={f.tipoConvocatoria}
              onChange={(e) =>
                set({ tipoConvocatoria: e.target.value as HistoryFilters["tipoConvocatoria"] })
              }
              className="h-9 rounded-lg border bg-background px-2"
            >
              <option value="todos">Todos los tipos</option>
              {Object.entries(TIPO_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              aria-label="Tipo de sesión"
              value={f.tipoSesion}
              onChange={(e) => set({ tipoSesion: e.target.value })}
              className="h-9 rounded-lg border bg-background px-2"
            >
              <option value="todos">Todas las sesiones</option>
              <option value="entreno">Entrenos</option>
              <option value="partido">Partidos</option>
              {tiposSesion
                .filter((t) => !t.includes("PARTIDO"))
                .map((t) => (
                  <option key={t} value={t}>
                    {t.charAt(0) + t.slice(1).toLowerCase()}
                  </option>
                ))}
            </select>
            <label className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={f.soloConRespuesta}
                onChange={(e) => set({ soloConRespuesta: e.target.checked })}
              />
              Solo días con respuesta
            </label>
            {filtered && (
              <button
                onClick={() => setF(DEFAULT_HISTORY_FILTERS)}
                className="h-9 px-3 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                Limpiar filtros
              </button>
            )}
          </div>

          {rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No hay sesiones con estos filtros.
            </p>
          ) : (
            <>
              {/* Resumen */}
              <div
                className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3"
                data-testid="ficha-resumen"
                data-pdf-keep
              >
                <MetricCard
                  label="Convocatorias"
                  value={sum.convocatorias}
                  hint={`${sum.sesiones} sesiones`}
                />
                <MetricCard
                  label="Sesiones con respuesta"
                  value={sum.conRespuesta}
                  hint={
                    sum.pctRespuesta === null
                      ? undefined
                      : `${fmt(sum.pctRespuesta)} % de respuesta`
                  }
                />
                <MetricCard
                  label="Carga total (UA)"
                  value={fmt(sum.cargaTotal)}
                  hint={`Media ${fmt(sum.cargaMedia)} UA/sesión`}
                  tone={sum.cargaMedia === null ? "default" : uaStatus(sum.cargaMedia)}
                />
                <MetricCard
                  label="RPE · Fatiga media"
                  value={`${fmt(sum.rpeMedio, 1)} · ${fmt(sum.fatigaMedia, 1)}`}
                />
                <MetricCard
                  label="Minutos de partido"
                  value={fmt(sum.minutosTotales)}
                  hint={
                    sum.partidosConMinutos
                      ? `${fmt(sum.minutosPorPartido, 1)} por partido (${sum.partidosConMinutos})`
                      : "Sin minutos registrados"
                  }
                />
                <MetricCard
                  label="Z medio de fatiga"
                  value={fmt(sum.zFatigaMedio, 2)}
                  hint={`Z medio de carga: ${fmt(sum.zCargaMedio, 2)}`}
                />
              </div>

              {/* Gráficos */}
              <div className="grid gap-4 xl:grid-cols-2">
                <div className="rounded-lg border bg-card p-4" data-pdf-keep>
                  <h3 className="text-sm font-medium mb-2">Carga por sesión y ACWR</h3>
                  <ResponsiveContainer width="100%" height={260}>
                    <ComposedChart data={serie} margin={{ top: 5, right: 5, bottom: 0, left: -15 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10 }}
                        interval="preserveStartEnd"
                        minTickGap={20}
                      />
                      <YAxis yAxisId="ua" tick={{ fontSize: 10 }} />
                      <YAxis
                        yAxisId="ac"
                        orientation="right"
                        tick={{ fontSize: 10 }}
                        domain={[0, 2]}
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        labelFormatter={(l, p) =>
                          `${l} · ${p?.[0]?.payload?.tipo ?? ""} · ${p?.[0]?.payload?.conv ?? ""}`
                        }
                      />
                      <ReferenceLine
                        yAxisId="ua"
                        y={optimo}
                        stroke="var(--warning)"
                        strokeDasharray="4 4"
                      />
                      <ReferenceLine
                        yAxisId="ua"
                        y={moderado}
                        stroke="var(--danger)"
                        strokeDasharray="4 4"
                      />
                      <Bar yAxisId="ua" dataKey="carga" name="Carga (UA)" isAnimationActive={false}>
                        {serie.map((d, i) => (
                          <Cell key={i} fill={color(d.cid)} />
                        ))}
                      </Bar>
                      <Line
                        yAxisId="ac"
                        dataKey="acwr"
                        name="ACWR"
                        stroke="var(--foreground)"
                        dot={false}
                        strokeWidth={1.5}
                        connectNulls
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px] text-muted-foreground">
                    {porConv.map((c) => (
                      <span key={c.callUpId} className="flex items-center gap-1">
                        <span
                          className="size-2.5 rounded-sm"
                          style={{ background: color(c.callUpId) }}
                        />
                        {c.callUpName.split(" — ")[0]}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border bg-card p-4" data-pdf-keep>
                  <h3 className="text-sm font-medium mb-2">Fatiga y Z-score de fatiga</h3>
                  <ResponsiveContainer width="100%" height={260}>
                    <ComposedChart data={serie} margin={{ top: 5, right: 5, bottom: 0, left: -15 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10 }}
                        interval="preserveStartEnd"
                        minTickGap={20}
                      />
                      <YAxis yAxisId="f" domain={[0, 10]} tick={{ fontSize: 10 }} />
                      <YAxis
                        yAxisId="z"
                        orientation="right"
                        domain={[-3, 3]}
                        tick={{ fontSize: 10 }}
                      />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <ReferenceLine yAxisId="z" y={0} stroke="var(--muted-foreground)" />
                      <Line
                        yAxisId="f"
                        dataKey="fatiga"
                        name="Fatiga"
                        stroke="#f59e0b"
                        dot={{ r: 2 }}
                        connectNulls
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="z"
                        dataKey="zFatiga"
                        name="Z fatiga"
                        stroke="#60a5fa"
                        dot={{ r: 2 }}
                        connectNulls
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                <div className="rounded-lg border bg-card p-4 xl:col-span-2" data-pdf-keep>
                  <h3 className="text-sm font-medium mb-2">
                    Carga media y minutos por convocatoria
                  </h3>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={barras} margin={{ top: 5, right: 5, bottom: 0, left: -15 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} />
                      <YAxis yAxisId="ua" tick={{ fontSize: 10 }} />
                      <YAxis yAxisId="min" orientation="right" tick={{ fontSize: 10 }} />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        labelFormatter={(_, p) => p?.[0]?.payload?.full ?? ""}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar
                        yAxisId="ua"
                        dataKey="cargaMedia"
                        name="Carga media (UA)"
                        isAnimationActive={false}
                      >
                        {barras.map((b) => (
                          <Cell key={b.cid} fill={color(b.cid)} />
                        ))}
                      </Bar>
                      <Bar
                        yAxisId="min"
                        dataKey="minutos"
                        name="Minutos de partido"
                        fill="var(--muted-foreground)"
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Tabla por convocatoria */}
              <div className="rounded-lg border bg-card" data-pdf-keep>
                <h3 className="text-sm font-medium px-4 pt-4 pb-2">Por convocatoria</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs" data-testid="tabla-convocatorias">
                    <thead className="bg-muted/40 text-left">
                      <tr>
                        <th className="p-2">Convocatoria</th>
                        <th className="p-2">Fechas</th>
                        <th className="p-2 text-right">Sesiones</th>
                        <th className="p-2 text-right">Respuestas</th>
                        <th className="p-2 text-right">Carga total</th>
                        <th className="p-2 text-right">Carga media</th>
                        <th className="p-2 text-right">RPE</th>
                        <th className="p-2 text-right">Fatiga</th>
                        <th className="p-2 text-right">Minutos</th>
                        <th className="p-2 text-right">Z fatiga</th>
                        <th className="p-2 text-right">Z carga</th>
                      </tr>
                    </thead>
                    <tbody>
                      {porConv.map((c) => (
                        <tr key={c.callUpId} className="border-t">
                          <td className="p-2">
                            <Link
                              to={`/convocatorias/${c.callUpId}/jugador/${encodeURIComponent(c.formName)}`}
                              className="flex items-center gap-1.5 hover:underline"
                            >
                              <span
                                className="size-2.5 rounded-sm shrink-0"
                                style={{ background: color(c.callUpId) }}
                              />
                              {c.callUpName}
                            </Link>
                          </td>
                          <td className="p-2 whitespace-nowrap">
                            {fmtDate(c.desde)} → {fmtDate(c.hasta)}
                          </td>
                          <td className="p-2 text-right tabular-nums">{c.sesiones}</td>
                          <td className="p-2 text-right tabular-nums">{c.conRespuesta}</td>
                          <td className="p-2 text-right tabular-nums">{fmt(c.cargaTotal)}</td>
                          <td
                            className="p-2 text-right tabular-nums font-medium"
                            style={{
                              color:
                                c.cargaMedia === null
                                  ? undefined
                                  : statusColor(uaStatus(c.cargaMedia)),
                            }}
                          >
                            {fmt(c.cargaMedia)}
                          </td>
                          <td className="p-2 text-right tabular-nums">{fmt(c.rpeMedio, 1)}</td>
                          <td className="p-2 text-right tabular-nums">{fmt(c.fatigaMedia, 1)}</td>
                          <td className="p-2 text-right tabular-nums">
                            {c.partidosConMinutos ? fmt(c.minutosTotales, 1) : "—"}
                          </td>
                          <td className="p-2 text-right tabular-nums">{fmt(c.zFatigaMedio, 2)}</td>
                          <td className="p-2 text-right tabular-nums">{fmt(c.zCargaMedio, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Detalle sesión a sesión */}
              <details className="rounded-lg border bg-card" open>
                <summary className="text-sm font-medium px-4 py-3 cursor-pointer">
                  Sesión a sesión ({rows.length})
                </summary>
                <div className={`overflow-x-auto ${exporting ? "" : "max-h-[520px]"}`}>
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40 text-left sticky top-0">
                      <tr>
                        <th className="p-2">Fecha</th>
                        <th className="p-2">Convocatoria</th>
                        <th className="p-2">Tipo</th>
                        <th className="p-2 text-right">Duración</th>
                        <th className="p-2 text-right">RPE</th>
                        <th className="p-2 text-right">Fatiga</th>
                        <th className="p-2 text-right">Carga</th>
                        <th className="p-2 text-right">Minutos</th>
                        <th className="p-2 text-right">Carga jugada</th>
                        <th className="p-2 text-right">Z fatiga</th>
                        <th className="p-2 text-right">Z carga</th>
                        <th className="p-2 text-right">ACWR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr
                          key={r.callUpId + r.sessionId}
                          className={`border-t ${r.hasResponse ? "" : "text-muted-foreground"}`}
                        >
                          <td className="p-2 whitespace-nowrap">
                            {fmtDate(r.date)} {r.dayLabel}
                          </td>
                          <td className="p-2 whitespace-nowrap">{r.callUpName.split(" — ")[0]}</td>
                          <td className="p-2">{r.type}</td>
                          <td className="p-2 text-right tabular-nums">{r.duration}</td>
                          <td className="p-2 text-right tabular-nums">
                            {r.hasResponse ? fmt(r.rpe, 1) : "sin respuesta"}
                          </td>
                          <td className="p-2 text-right tabular-nums">{fmt(r.fatiga, 1)}</td>
                          <td
                            className="p-2 text-right tabular-nums"
                            style={{
                              color: r.carga === null ? undefined : statusColor(uaStatus(r.carga)),
                            }}
                          >
                            {fmt(r.carga)}
                          </td>
                          <td className="p-2 text-right tabular-nums">{fmt(r.minutos, 1)}</td>
                          <td className="p-2 text-right tabular-nums">{fmt(r.cargaJugada)}</td>
                          <td className="p-2 text-right tabular-nums">{fmt(r.zFatiga, 2)}</td>
                          <td className="p-2 text-right tabular-nums">{fmt(r.zCarga, 2)}</td>
                          <td className="p-2 text-right tabular-nums">{fmt(r.acwr, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </div>
      </div>
      {ficha && <PlayerFormDialog open={editing} onOpenChange={setEditing} player={ficha} />}
    </AppLayout>
  );
}
