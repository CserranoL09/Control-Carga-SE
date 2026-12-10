import { useMemo, useState } from "react";
import { toast } from "sonner";
import { proposePlayers, unregisteredNames, type ProposedPlayer } from "@/lib/player-history";
import {
  getRegistryPlayers,
  newPlayerId,
  playerKey,
  usePlayerRegistry,
  type StoredPlayer,
} from "@/lib/player-registry";
import { players as plantillaFija } from "@/lib/mock-data";
import { savePlayers } from "@/lib/store";
import type { FormResponse } from "@/lib/sheets-service";
import { useConnection, OFFLINE_SAVE_MSG } from "@/lib/offline";
import { PlayerAvatar } from "./PlayerAvatar";

/**
 * Primera carga: propone una ficha por cada nombre del Form, uniendo los que parecen el
 * mismo jugador. Nada se guarda hasta pulsar "Crear fichas".
 */
export function FirstLoadPanel({ responses }: { responses: FormResponse[] }) {
  const { online } = useConnection();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<(ProposedPlayer & { on: boolean; split: boolean })[]>([]);
  const [saving, setSaving] = useState(false);

  const start = () => {
    setRows(
      proposePlayers(responses, plantillaFija).map((p) => ({ ...p, on: true, split: false })),
    );
    setOpen(true);
  };

  const edit = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function create() {
    const list: StoredPlayer[] = [];
    for (const r of rows.filter((x) => x.on)) {
      const groups = r.split
        ? [r.name, ...r.aliases].map((n) => ({ name: n, aliases: [] as string[] }))
        : [{ name: r.name, aliases: r.aliases }];
      for (const g of groups)
        list.push({
          id: newPlayerId(g.name),
          name: g.name.trim(),
          aliases: g.aliases,
          position: r.position,
          number: r.number,
          club: "",
          birthDate: "",
          active: true,
          photoUpdated: "",
          notes: "",
        });
    }
    const keys = list.map((p) => playerKey(p.name));
    if (new Set(keys).size !== keys.length) {
      toast.error("Hay dos fichas con el mismo nombre: revísalo.");
      return;
    }
    setSaving(true);
    try {
      await savePlayers(list.map((player) => ({ player })));
      toast.success(`${list.length} fichas creadas`);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  if (!open)
    return (
      <div className="rounded-lg border bg-card p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-medium">Todavía no hay fichas de jugadores</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Puedo proponerte una ficha por cada nombre que aparece en el formulario (
            {responses.length} respuestas). Nada se guarda hasta que lo confirmes.
          </p>
        </div>
        <button
          onClick={start}
          className="px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground font-medium"
        >
          Crear fichas desde las respuestas
        </button>
      </div>
    );

  const n = rows.filter((r) => r.on).reduce((a, r) => a + (r.split ? 1 + r.aliases.length : 1), 0);
  return (
    <div className="rounded-lg border bg-card p-5 space-y-3" data-testid="first-load">
      <div>
        <h3 className="font-medium">Fichas propuestas</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Los nombres parecidos van juntos como un solo jugador (marcados ⚠): si no son la misma
          persona, pulsa "Separar". La foto que ves es la que ya hay en la app.
        </p>
      </div>
      <div className="overflow-x-auto border rounded-md">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs">
            <tr>
              <th className="p-2 w-6" />
              <th className="p-2">Jugador</th>
              <th className="p-2">Otros nombres en el Form</th>
              <th className="p-2">Posición</th>
              <th className="p-2">Dorsal</th>
              <th className="p-2 text-right">Respuestas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.name + i} className={`border-t ${r.on ? "" : "opacity-50"}`}>
                <td className="p-2">
                  <input
                    type="checkbox"
                    aria-label={`Crear ficha de ${r.name}`}
                    checked={r.on}
                    onChange={(e) => edit(i, { on: e.target.checked })}
                  />
                </td>
                <td className="p-2">
                  <div className="flex items-center gap-2">
                    <PlayerAvatar name={r.name} size={28} />
                    <input
                      value={r.name}
                      onChange={(e) => edit(i, { name: e.target.value })}
                      aria-label="Nombre"
                      className="border rounded px-1.5 py-1 bg-background w-40"
                    />
                  </div>
                </td>
                <td className="p-2 text-xs">
                  {r.aliases.length ? (
                    <span className={r.merged && !r.split ? "text-amber-600" : ""}>
                      {!r.split && r.merged && "⚠ "}
                      {r.aliases.join(", ")}
                      {r.split ? " (fichas separadas)" : ""}
                      <button
                        className="ml-2 underline"
                        onClick={() => edit(i, { split: !r.split })}
                      >
                        {r.split ? "Unir" : "Separar"}
                      </button>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="p-2">
                  <select
                    value={r.position}
                    onChange={(e) =>
                      edit(i, { position: e.target.value as StoredPlayer["position"] })
                    }
                    aria-label="Posición"
                    className="border rounded px-1 py-1 bg-background text-xs"
                  >
                    <option value="">—</option>
                    {["Portero", "Cierre", "Ala", "Pívot", "Universal"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </td>
                <td className="p-2">
                  <input
                    value={r.number}
                    onChange={(e) => edit(i, { number: e.target.value })}
                    aria-label="Dorsal"
                    className="border rounded px-1.5 py-1 bg-background w-14"
                  />
                </td>
                <td className="p-2 text-right tabular-nums text-xs">
                  {Object.entries(r.counts)
                    .map(([k, v]) => (r.aliases.length ? `${k}: ${v}` : String(v)))
                    .join(" · ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3">
        <button
          onClick={create}
          disabled={saving || !n || !online}
          title={online ? undefined : OFFLINE_SAVE_MSG}
          className="px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground font-medium disabled:opacity-50"
        >
          {saving ? "Creando…" : `Crear ${n} fichas`}
        </button>
        <button onClick={() => setOpen(false)} className="text-sm underline">
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Nombres del Form sin ficha: crear jugador o asignarlos como alias de uno existente */
export function UnregisteredNamesPanel({
  responses,
  onCreate,
}: {
  responses: FormResponse[];
  onCreate: (name: string) => void;
}) {
  const { online } = useConnection();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const registry = usePlayerRegistry();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- un alias nuevo cambia la lista
  const names = useMemo(() => unregisteredNames(responses), [responses, registry]);
  const fichas = getRegistryPlayers()
    .filter((p) => p.active)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  if (!names.length) return null;

  async function asAlias(name: string, id: string) {
    const p = fichas.find((x) => x.id === id);
    if (!p) return;
    setBusy(name);
    try {
      await savePlayers([{ player: { ...p, aliases: [...p.aliases, name] } }]);
      toast.success(`"${name}" es ahora un alias de ${p.name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div
      className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm"
      data-testid="unregistered"
    >
      <button onClick={() => setOpen((o) => !o)} className="font-medium text-left">
        ⚠ {names.length} {names.length === 1 ? "nombre" : "nombres"} del formulario sin ficha{" "}
        <span className="underline text-xs font-normal">{open ? "ocultar" : "ver"}</span>
      </button>
      {open && (
        <ul className="mt-3 space-y-2">
          {names.map((n) => (
            <li key={n.name} className="flex flex-wrap items-center gap-2">
              <PlayerAvatar name={n.name} size={24} />
              <span className="font-medium min-w-[140px]">{n.name}</span>
              <span className="text-xs text-muted-foreground w-24">{n.n} respuestas</span>
              <button
                onClick={() => onCreate(n.name)}
                disabled={!online}
                className="px-2 py-1 rounded-md border text-xs hover:bg-muted disabled:opacity-50"
              >
                Crear jugador
              </button>
              <select
                aria-label={`Es alias de… (${n.name})`}
                value=""
                disabled={!online || busy === n.name}
                onChange={(e) => e.target.value && void asAlias(n.name, e.target.value)}
                className="h-7 rounded-md border bg-background px-1 text-xs"
              >
                <option value="">Es alias de…</option>
                {fichas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
