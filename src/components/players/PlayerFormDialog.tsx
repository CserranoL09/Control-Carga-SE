import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { PhotoCropper } from "./PhotoCropper";
import { getPlayerPhoto } from "@/lib/player-photos";
import {
  POSICIONES,
  getRegistryPlayers,
  newPlayerId,
  playerKey,
  type StoredPlayer,
} from "@/lib/player-registry";
import { savePlayers } from "@/lib/store";
import { useConnection, OFFLINE_SAVE_MSG } from "@/lib/offline";

const EMPTY: StoredPlayer = {
  id: "",
  name: "",
  aliases: [],
  position: "",
  number: "",
  club: "",
  birthDate: "",
  active: true,
  photoUpdated: "",
  notes: "",
};

const splitAliases = (s: string) =>
  s
    .split(/[|,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Alta o edición de una ficha con su foto */
export function PlayerFormDialog({
  open,
  onOpenChange,
  player,
  initialName,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Ficha a editar; sin ella es un jugador nuevo */
  player?: StoredPlayer;
  /** Nombre del Form con que empezar (desde "Crear jugador") */
  initialName?: string;
  onSaved?: (p: StoredPlayer) => void;
}) {
  const { online } = useConnection();
  const [p, setP] = useState<StoredPlayer>(EMPTY);
  const [aliasText, setAliasText] = useState("");
  const [foto, setFoto] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const base = player ?? { ...EMPTY, name: initialName ?? "" };
    setP(base);
    setAliasText(base.aliases.join(", "));
    setFoto(undefined);
  }, [open, player, initialName]);

  const set = (patch: Partial<StoredPlayer>) => setP((x) => ({ ...x, ...patch }));
  const aliases = splitAliases(aliasText).filter((a) => playerKey(a) !== playerKey(p.name));

  // Nombre o alias que ya usa otra ficha
  const others = getRegistryPlayers().filter((x) => x.id !== p.id);
  const taken = [p.name, ...aliases].filter(
    (n) =>
      n.trim() &&
      others.some((o) => [o.name, ...o.aliases].some((m) => playerKey(m) === playerKey(n))),
  );
  const valid = !!p.name.trim() && taken.length === 0;
  const preview =
    foto !== undefined ? foto : player ? getPlayerPhoto(player.name) : getPlayerPhoto(p.name);

  async function save() {
    if (!valid) return;
    setSaving(true);
    const final: StoredPlayer = {
      ...p,
      id: p.id || newPlayerId(p.name),
      name: p.name.trim(),
      aliases,
    };
    try {
      await savePlayers([{ player: final, foto }]);
      toast.success(player ? "Ficha guardada" : `${final.name} dado de alta`);
      onOpenChange(false);
      onSaved?.(final);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{player ? `Editar ${player.name}` : "Nuevo jugador"}</DialogTitle>
          <DialogDescription>
            La foto se guarda en la pestaña "Jugadores" y sale en toda la app donde aparezca el
            jugador.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-1">
          <PhotoCropper current={preview} onChange={setFoto} />

          <div className="grid gap-1.5">
            <Label htmlFor="pf-name">Nombre *</Label>
            <Input
              id="pf-name"
              value={p.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="Como quieres que se vea"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pf-alias">Otros nombres en el Form</Label>
            <Input
              id="pf-alias"
              value={aliasText}
              onChange={(e) => setAliasText(e.target.value)}
              placeholder="Separados por comas: DANI Z, DANI ZURDO"
            />
          </div>
          {taken.length > 0 && (
            <p className="text-xs text-destructive">Ya lo usa otra ficha: {taken.join(", ")}</p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="pf-pos">Posición</Label>
              <select
                id="pf-pos"
                value={p.position}
                onChange={(e) => set({ position: e.target.value as StoredPlayer["position"] })}
                className="h-9 rounded-md border bg-background px-2 text-sm"
              >
                <option value="">—</option>
                {POSICIONES.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pf-num">Dorsal</Label>
              <Input
                id="pf-num"
                inputMode="numeric"
                value={p.number}
                onChange={(e) => set({ number: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5 col-span-2 sm:col-span-1">
              <Label htmlFor="pf-birth">Fecha de nacimiento</Label>
              <Input
                id="pf-birth"
                type="date"
                value={p.birthDate}
                onChange={(e) => set({ birthDate: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pf-club">Club</Label>
            <Input id="pf-club" value={p.club} onChange={(e) => set({ club: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pf-notes">Notas</Label>
            <Textarea
              id="pf-notes"
              rows={2}
              value={p.notes}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={p.active}
              onChange={(e) => set({ active: e.target.checked })}
            />
            Activo
          </label>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            onClick={save}
            disabled={!valid || saving || !online}
            title={online ? undefined : OFFLINE_SAVE_MSG}
          >
            {saving ? "Guardando…" : "Guardar"}
          </Button>
        </DialogFooter>
        {!online && <p className="text-xs text-muted-foreground text-right">{OFFLINE_SAVE_MSG}</p>}
      </DialogContent>
    </Dialog>
  );
}
