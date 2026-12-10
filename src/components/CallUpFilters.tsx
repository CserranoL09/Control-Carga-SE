import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Search, X } from "lucide-react";
import {
  DEFAULT_FILTERS,
  ORDEN_LABEL,
  TIPO_LABEL,
  isFiltered,
  type CallUpFilterState,
  type EstadoFiltro,
  type Orden,
  type TipoFiltro,
} from "@/lib/callup-filters";

const selectCls =
  "h-9 rounded-lg border bg-background px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

/** Barra para buscar, filtrar y ordenar las convocatorias */
export function CallUpFilters({
  value,
  onChange,
  years,
  total,
  shown,
}: {
  value: CallUpFilterState;
  onChange: (f: CallUpFilterState) => void;
  years: number[];
  total: number;
  shown: number;
}) {
  // El buscador filtra 200 ms después de dejar de escribir
  const [text, setText] = useState(value.q);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => setText(value.q), [value.q]);
  useEffect(() => {
    if (text === latest.current.q) return;
    const t = setTimeout(() => onChange({ ...latest.current, q: text }), 200);
    return () => clearTimeout(t);
  }, [text, onChange]);

  const set = (patch: Partial<CallUpFilterState>) => onChange({ ...value, ...patch });
  const activo = isFiltered({ ...value, q: text });

  return (
    <div className="mb-5 space-y-2" role="search" aria-label="Filtrar convocatorias">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setText("");
            }}
            placeholder="Buscar por nombre, sede o rival…"
            aria-label="Buscar convocatorias"
            className="h-9 w-full rounded-lg border bg-background pl-8 pr-8 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 [&::-webkit-search-cancel-button]:hidden"
          />
          {text && (
            <button
              type="button"
              onClick={() => {
                setText("");
                set({ q: "" });
              }}
              aria-label="Borrar búsqueda"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-muted"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <select
          aria-label="Estado"
          value={value.estado}
          onChange={(e) => set({ estado: e.target.value as EstadoFiltro })}
          className={selectCls}
        >
          <option value="todas">Todas</option>
          <option value="en-curso">En curso</option>
          <option value="finalizadas">Finalizadas</option>
        </select>

        <select
          aria-label="Año"
          value={value.anio}
          onChange={(e) => set({ anio: e.target.value })}
          className={selectCls}
        >
          <option value="todos">Todos los años</option>
          {years.map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
          {value.anio !== "todos" && !years.includes(Number(value.anio)) && (
            <option value={value.anio}>{value.anio}</option>
          )}
        </select>

        <select
          aria-label="Tipo"
          value={value.tipo}
          onChange={(e) => set({ tipo: e.target.value as TipoFiltro })}
          className={selectCls}
        >
          <option value="todos">Todos los tipos</option>
          {(Object.keys(TIPO_LABEL) as (keyof typeof TIPO_LABEL)[]).map((t) => (
            <option key={t} value={t}>
              {TIPO_LABEL[t]}
            </option>
          ))}
        </select>

        <div className="flex items-center">
          <select
            aria-label="Ordenar por"
            value={value.orden}
            onChange={(e) => set({ orden: e.target.value as Orden })}
            className={`${selectCls} rounded-r-none`}
          >
            {(Object.keys(ORDEN_LABEL) as Orden[]).map((o) => (
              <option key={o} value={o}>
                {ORDEN_LABEL[o]}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => set({ invertir: !value.invertir })}
            aria-label={value.invertir ? "Orden invertido: volver al normal" : "Invertir el orden"}
            aria-pressed={value.invertir}
            title="Invertir el orden"
            className={`h-9 px-2 rounded-r-lg border border-l-0 hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
              value.invertir ? "bg-muted text-primary" : "bg-background"
            }`}
          >
            {value.invertir ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}
          </button>
        </div>

        {activo && (
          <button
            type="button"
            onClick={() => {
              setText("");
              onChange(DEFAULT_FILTERS);
            }}
            className="h-9 px-3 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span aria-live="polite">
          Mostrando {shown} de {total} convocatorias
        </span>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={value.fijarEnCurso}
            onChange={(e) => set({ fijarEnCurso: e.target.checked })}
            className="accent-[color:var(--primary)]"
          />
          Fijar las que están en curso
        </label>
      </div>
    </div>
  );
}
