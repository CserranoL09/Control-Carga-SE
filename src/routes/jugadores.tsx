import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, Pencil, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { AppLayout } from "@/components/AppLayout";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { FirstLoadPanel, UnregisteredNamesPanel } from "@/components/players/PlayerSetupPanels";
import { CallUpMultiSelect } from "@/components/players/CallUpMultiSelect";
import { usePlayersData } from "@/hooks/usePlayersData";
import { availableYears } from "@/lib/callup-filters";
import { summarize } from "@/lib/player-history";
import {
  POSICIONES,
  getRegistryPlayers,
  isRegistrySupported,
  usePlayerRegistry,
  type StoredPlayer,
} from "@/lib/player-registry";
import {
  DEFAULT_PLAYER_FILTERS,
  PLAYER_SORT_LABEL,
  filterPlayers,
  hasPlayerUrlFilters,
  isPlayerFiltered,
  loadPlayerFilters,
  playerFiltersFromUrl,
  playerFiltersToUrl,
  savePlayerFilters,
  sortPlayers,
  type PlayerFilterState,
  type PlayerListItem,
  type PlayerSort,
} from "@/lib/player-filters";
import { deactivatePlayer, savePlayers } from "@/lib/store";
import { useConnection, OFFLINE_SAVE_MSG } from "@/lib/offline";

const selectCls =
  "h-9 rounded-lg border bg-background px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

export default function Jugadores() {
  useEffect(() => {
    document.title = "Jugadores · SE-FS Load";
  }, []);
  usePlayerRegistry();
  const { online } = useConnection();
  const { callUps, responses, responsesSupported, history, loading, error } = usePlayersData();

  // Filtros: la URL manda; si no trae, los últimos de este navegador
  const [params, setParams] = useSearchParams();
  const [f, setF] = useState<PlayerFilterState>(() =>
    hasPlayerUrlFilters(params) ? playerFiltersFromUrl(params) : loadPlayerFilters(),
  );
  const [text, setText] = useState(f.q);
  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.q === text ? x : { ...x, q: text })), 200);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    savePlayerFilters(f);
    const next = playerFiltersToUrl(f);
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);
  const set = (patch: Partial<PlayerFilterState>) => setF((x) => ({ ...x, ...patch }));
  const clear = () => {
    setText("");
    setF(DEFAULT_PLAYER_FILTERS);
  };

  const [dialog, setDialog] = useState<{ open: boolean; player?: StoredPlayer; name?: string }>({
    open: false,
  });
  const openNew = useCallback((name?: string) => setDialog({ open: true, name }), []);

  const fichas = getRegistryPlayers();
  const items: PlayerListItem[] = useMemo(
    () =>
      fichas.map((p) => {
        const rows = history.get(`id:${p.id}`) ?? [];
        const ids = [...new Set(rows.map((r) => r.callUpId))];
        const conv = ids
          .map((id) => callUps.find((c) => c.id === id))
          .filter((c): c is NonNullable<typeof c> => !!c)
          .sort((a, b) => b.startDate.localeCompare(a.startDate));
        return {
          player: p,
          callUpIds: ids,
          years: [
            ...new Set(
              conv.flatMap((c) => [Number(c.startDate.slice(0, 4)), Number(c.endDate.slice(0, 4))]),
            ),
          ],
          lastCallUp: conv[0]
            ? { id: conv[0].id, name: conv[0].name, date: conv[0].startDate }
            : null,
          cargaMedia: summarize(rows).cargaMedia,
        };
      }),
    [fichas, history, callUps],
  );
  const visibles = useMemo(() => sortPlayers(filterPlayers(items, f), f), [items, f]);
  const years = useMemo(() => availableYears(callUps), [callUps]);
  const activo = isPlayerFiltered({ ...f, q: text });

  async function toggleActive(p: StoredPlayer) {
    try {
      if (p.active) await deactivatePlayer(p);
      else await savePlayers([{ player: { ...p, active: true } }]);
      toast.success(p.active ? `${p.name} desactivado` : `${p.name} activado`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <AppLayout>
      <div className="px-4 sm:px-8 py-8 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Jugadores</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Fichas con foto y el histórico de cada jugador en todas sus convocatorias.
            </p>
          </div>
          <button
            onClick={() => openNew()}
            disabled={!online || !isRegistrySupported()}
            title={!online ? OFFLINE_SAVE_MSG : undefined}
            className="px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground font-medium hover:opacity-90 flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="size-3.5" /> Nuevo jugador
          </button>
        </div>

        {!loading && !isRegistrySupported() && (
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
            El Apps Script publicado es una versión anterior y no tiene la pestaña "Jugadores". Pega
            el Code.gs nuevo y publica una nueva versión para poder crear fichas y subir fotos.
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!responsesSupported && (
          <p className="text-sm text-muted-foreground">
            El Apps Script no envía las respuestas: el histórico no está disponible.
          </p>
        )}

        {loading ? (
          <div className="py-20 text-center text-sm text-muted-foreground">Cargando jugadores…</div>
        ) : (
          <>
            {isRegistrySupported() && fichas.length === 0 && responses.length > 0 && (
              <FirstLoadPanel responses={responses} />
            )}
            {fichas.length > 0 && (
              <UnregisteredNamesPanel responses={responses} onCreate={openNew} />
            )}

            {fichas.length > 0 && (
              <div className="space-y-2" role="search" aria-label="Filtrar jugadores">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type="search"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => e.key === "Escape" && setText("")}
                      placeholder="Buscar por nombre o alias…"
                      aria-label="Buscar jugadores"
                      className="h-9 w-full rounded-lg border bg-background pl-8 pr-8 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 [&::-webkit-search-cancel-button]:hidden"
                    />
                    {text && (
                      <button
                        onClick={() => setText("")}
                        aria-label="Borrar búsqueda"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-muted"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <select
                    aria-label="Posición"
                    value={f.posicion}
                    onChange={(e) => set({ posicion: e.target.value })}
                    className={selectCls}
                  >
                    <option value="todas">Todas las posiciones</option>
                    {POSICIONES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                    <option value="sin">Sin posición</option>
                  </select>
                  <select
                    aria-label="Estado"
                    value={f.estado}
                    onChange={(e) => set({ estado: e.target.value as PlayerFilterState["estado"] })}
                    className={selectCls}
                  >
                    <option value="activos">Activos</option>
                    <option value="inactivos">Inactivos</option>
                    <option value="todos">Todos</option>
                  </select>
                  <CallUpMultiSelect
                    callUps={callUps}
                    value={f.convocatorias}
                    onChange={(v) => set({ convocatorias: v })}
                  />
                  <select
                    aria-label="Año"
                    value={f.anio}
                    onChange={(e) => set({ anio: e.target.value })}
                    className={selectCls}
                  >
                    <option value="todos">Todos los años</option>
                    {years.map((y) => (
                      <option key={y} value={String(y)}>
                        {y}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center">
                    <select
                      aria-label="Ordenar por"
                      value={f.orden}
                      onChange={(e) => set({ orden: e.target.value as PlayerSort })}
                      className={`${selectCls} rounded-r-none`}
                    >
                      {(Object.keys(PLAYER_SORT_LABEL) as PlayerSort[]).map((o) => (
                        <option key={o} value={o}>
                          {PLAYER_SORT_LABEL[o]}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => set({ invertir: !f.invertir })}
                      aria-label="Invertir el orden"
                      aria-pressed={f.invertir}
                      className={`h-9 px-2 rounded-r-lg border border-l-0 hover:bg-muted ${f.invertir ? "bg-muted text-primary" : "bg-background"}`}
                    >
                      {f.invertir ? (
                        <ArrowUp className="size-4" />
                      ) : (
                        <ArrowDown className="size-4" />
                      )}
                    </button>
                  </div>
                  {activo && (
                    <button
                      onClick={clear}
                      className="h-9 px-3 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-muted"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  Mostrando {visibles.length} de {fichas.length} jugadores
                </p>
              </div>
            )}

            {fichas.length > 0 && visibles.length === 0 && (
              <div className="text-center py-16 text-muted-foreground text-sm space-y-3">
                <p>Ningún jugador coincide con los filtros</p>
                <button
                  onClick={clear}
                  className="px-3 py-1.5 rounded-md border text-foreground hover:bg-muted"
                >
                  Limpiar filtros
                </button>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {visibles.map(({ player: p, callUpIds, lastCallUp, cargaMedia }) => (
                <div
                  key={p.id}
                  className={`rounded-lg border bg-card p-4 hover:border-primary/60 transition-colors group relative ${p.active ? "" : "opacity-60"}`}
                >
                  <Link
                    to={`/jugadores/${encodeURIComponent(p.id)}`}
                    className="flex items-center gap-3"
                  >
                    <PlayerAvatar name={p.name} size={56} />
                    <div className="min-w-0">
                      <div className="font-semibold truncate">
                        {p.number && (
                          <span className="text-muted-foreground tabular-nums mr-1.5">
                            {p.number}
                          </span>
                        )}
                        {p.name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {p.position || "Sin posición"}
                        {!p.active && " · Inactivo"}
                      </div>
                    </div>
                  </Link>
                  <div className="mt-3 pt-3 border-t grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-muted-foreground">Convocatorias</div>
                      <div className="text-base font-semibold tabular-nums">{callUpIds.length}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Carga media</div>
                      <div className="text-base font-semibold tabular-nums">
                        {cargaMedia === null ? "—" : Math.round(cargaMedia)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-muted-foreground">Última</div>
                      <div className="truncate" title={lastCallUp?.name}>
                        {lastCallUp ? lastCallUp.name.split(" — ")[0] : "—"}
                      </div>
                    </div>
                  </div>
                  <div className="absolute top-2 right-2 flex gap-1 opacity-100 sm:opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      onClick={() => setDialog({ open: true, player: p })}
                      disabled={!online}
                      aria-label={`Editar ${p.name}`}
                      className="p-1.5 rounded hover:bg-muted disabled:opacity-40"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      onClick={() => void toggleActive(p)}
                      disabled={!online}
                      className="px-1.5 text-[11px] rounded hover:bg-muted disabled:opacity-40"
                    >
                      {p.active ? "Desactivar" : "Activar"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <PlayerFormDialog
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        player={dialog.player}
        initialName={dialog.name}
      />
    </AppLayout>
  );
}
