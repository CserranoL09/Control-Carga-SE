/**
 * Datos para la página Jugadores y la ficha: todo lo de fetchAllData (una petición, con
 * copia sin conexión) y el histórico de cada jugador calculado UNA vez.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fetchAllData,
  type StoredCallUp,
  type StoredMinutes,
  type StoredSession,
} from "@/lib/store";
import type { FormResponse } from "@/lib/sheets-service";
import { buildAllHistory } from "@/lib/player-history";
import { usePlayerRegistry } from "@/lib/player-registry";
import { onReconnect } from "@/lib/offline";

interface Data {
  callUps: StoredCallUp[];
  sessions: StoredSession[];
  responses: FormResponse[];
  minutes: StoredMinutes[];
  /** false con un Apps Script antiguo que no manda las respuestas */
  responsesSupported: boolean;
}

const EMPTY: Data = {
  callUps: [],
  sessions: [],
  responses: [],
  minutes: [],
  responsesSupported: true,
};

export function usePlayersData() {
  const [data, setData] = useState<Data>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const registry = usePlayerRegistry();

  const refresh = useCallback(async (fresh = false) => {
    setError(null);
    try {
      const d = await fetchAllData({ fresh });
      setData({
        callUps: d.callUps,
        sessions: d.sessions,
        responses: d.responses ?? [],
        minutes: d.minutes,
        responsesSupported: d.responses !== null,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => onReconnect(() => void refresh()), [refresh]);

  // Se recalcula si cambian los datos o las fichas (un alias nuevo une grafías)
  const history = useMemo(
    () => buildAllHistory(data),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, registry],
  );

  return { ...data, history, loading, error, refresh };
}
