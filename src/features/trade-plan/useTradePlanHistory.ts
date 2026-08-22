import { useEffect, useRef, useState } from "react";
import type { PersistedTradePlanEvent } from "@/backend/tradePlanHistoryRepository";
import { isTradePlanHistoryEvent, type TradePlanHistoryEvent } from "./planViewModel";

const STORAGE_KEY = "spidertrade-plan-history-v1";
const HISTORY_LIMIT = 30;

export type TradePlanHistoryStorage = "LOADING" | "CLOUD" | "LOCAL";

type TradePlanHistoryCloud = {
  ensureSupabaseSession: typeof import("@/backend/supabaseClient")["ensureSupabaseSession"];
  listTradePlanHistory: typeof import("@/backend/tradePlanHistoryRepository")["listTradePlanHistory"];
  recordTradePlanHistory: typeof import("@/backend/tradePlanHistoryRepository")["recordTradePlanHistory"];
};

let cloudLoader: Promise<TradePlanHistoryCloud> | undefined;

function loadTradePlanHistoryCloud(): Promise<TradePlanHistoryCloud> {
  if (cloudLoader) return cloudLoader;
  const loading = Promise.all([
    import("@/backend/supabaseClient"),
    import("@/backend/tradePlanHistoryRepository"),
  ]).then(([auth, repository]) => ({
    ensureSupabaseSession: auth.ensureSupabaseSession,
    listTradePlanHistory: repository.listTradePlanHistory,
    recordTradePlanHistory: repository.recordTradePlanHistory,
  }));
  cloudLoader = loading;
  void loading.catch(() => {
    if (cloudLoader === loading) cloudLoader = undefined;
  });
  return loading;
}

function localEvents(): readonly PersistedTradePlanEvent[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter(isTradePlanHistoryEvent).slice(0, HISTORY_LIMIT) as PersistedTradePlanEvent[]
      : [];
  } catch {
    return [];
  }
}

export function mergeTradePlanHistoryEvents(current: readonly PersistedTradePlanEvent[], next: PersistedTradePlanEvent): readonly PersistedTradePlanEvent[] {
  return [next, ...current.filter((event) => event.eventKey !== next.eventKey)]
    .sort((left, right) => right.asOfCloseTime - left.asOfCloseTime || right.eventKey.localeCompare(left.eventKey))
    .slice(0, HISTORY_LIMIT);
}

function saveLocal(events: readonly PersistedTradePlanEvent[]): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(events.slice(0, HISTORY_LIMIT)));
}

export function useTradePlanHistory(event: TradePlanHistoryEvent | undefined): {
  events: readonly PersistedTradePlanEvent[];
  storage: TradePlanHistoryStorage;
} {
  const [events, setEvents] = useState<readonly PersistedTradePlanEvent[]>(localEvents);
  const [storage, setStorage] = useState<TradePlanHistoryStorage>("LOADING");
  const eventKeys = useRef(new Set(events.map((item) => item.eventKey)));
  const eventsRef = useRef(events);
  const pendingEventsRef = useRef(new Map<string, PersistedTradePlanEvent>());
  const remoteEventKeysRef = useRef(new Set<string>());

  useEffect(() => {
    eventsRef.current = events;
  }, [events]);

  useEffect(() => {
    let active = true;
    void loadTradePlanHistoryCloud()
      .then(async ({ ensureSupabaseSession, listTradePlanHistory, recordTradePlanHistory }) => {
        const session = await ensureSupabaseSession();
        if (!session) throw new Error("AUTH_REQUIRED");
        const remote = await listTradePlanHistory();
        if (!active) return;
        remoteEventKeysRef.current = new Set(remote.map((item) => item.eventKey));
        // Do not erase a lifecycle event emitted while auth/network was still
        // loading. The server dedupes it by event key when it is posted below.
        const merged = remote.reduce<readonly PersistedTradePlanEvent[]>(
          (current, remoteEvent) => mergeTradePlanHistoryEvents(current, remoteEvent),
          eventsRef.current,
        );
        eventKeys.current = new Set(merged.map((item) => item.eventKey));
        eventsRef.current = merged;
        setEvents(merged);
        saveLocal(merged);
        // Drain every new event emitted while auth/history was loading. A
        // single latest-event reference would silently strand earlier bars.
        while (active && pendingEventsRef.current.size > 0) {
          const pending = [...pendingEventsRef.current.values()];
          for (const pendingEvent of pending) {
            if (!active) return;
            if (remoteEventKeysRef.current.has(pendingEvent.eventKey)) {
              pendingEventsRef.current.delete(pendingEvent.eventKey);
              continue;
            }
            const saved = await recordTradePlanHistory(pendingEvent);
            if (!active) return;
            pendingEventsRef.current.delete(pendingEvent.eventKey);
            remoteEventKeysRef.current.add(saved.eventKey);
            const next = mergeTradePlanHistoryEvents(eventsRef.current, saved);
            eventsRef.current = next;
            eventKeys.current = new Set(next.map((item) => item.eventKey));
            saveLocal(next);
            setEvents(next);
          }
        }
        if (active) setStorage("CLOUD");
      })
      .catch(() => {
        if (!active) return;
        const fallback = localEvents();
        eventKeys.current = new Set(fallback.map((item) => item.eventKey));
        setEvents(fallback);
        setStorage("LOCAL");
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!event || eventKeys.current.has(event.eventKey)) return undefined;
    eventKeys.current.add(event.eventKey);
    pendingEventsRef.current.set(event.eventKey, event);
    const local = mergeTradePlanHistoryEvents(eventsRef.current, event);
    eventsRef.current = local;
    setEvents(local);
    saveLocal(local);

    if (storage !== "CLOUD") return undefined;
    let active = true;
    void loadTradePlanHistoryCloud()
      .then(({ recordTradePlanHistory }) => {
        if (!active || remoteEventKeysRef.current.has(event.eventKey)) return undefined;
        return recordTradePlanHistory(event);
      })
      .then((saved) => {
        if (!active || !saved) return;
        pendingEventsRef.current.delete(saved.eventKey);
        remoteEventKeysRef.current.add(saved.eventKey);
        setEvents((current) => {
          const merged = mergeTradePlanHistoryEvents(current, saved);
          eventsRef.current = merged;
          eventKeys.current = new Set(merged.map((item) => item.eventKey));
          saveLocal(merged);
          return merged;
        });
      })
      .catch(() => active && setStorage("LOCAL"));
    return () => { active = false; };
  }, [event, storage]);

  return { events, storage };
}

export { HISTORY_LIMIT as TRADE_PLAN_HISTORY_LIMIT };
