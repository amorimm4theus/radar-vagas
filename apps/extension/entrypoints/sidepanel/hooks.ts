// Hooks do painel lateral: conexão, tarefas e configurações.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { enabledDomains, serverFetchAllowed } from "../../lib/auto-submit";
import { KEYS } from "../../lib/connection";
import type { ConnectionState } from "../../lib/protocol";
import {
  API_BASE_KEY,
  CURSOR_KEY,
  cursorEnabled,
  DEFAULT_API_BASE,
  normalizeApiBase,
} from "../../lib/settings";
import {
  appendStep,
  createTasksApi,
  type QueueSummary,
  type Run,
  type StepEvent,
  type TasksApi,
} from "../../lib/tasks-api";

export function useApiBase() {
  const [base, setBase] = useState(DEFAULT_API_BASE);
  useEffect(() => {
    chrome.storage.local
      .get(API_BASE_KEY)
      .then((r) => setBase(normalizeApiBase(r[API_BASE_KEY] as string | undefined)));
  }, []);
  const save = useCallback(async (value: string) => {
    const next = normalizeApiBase(value);
    setBase(next);
    await chrome.storage.local.set({ [API_BASE_KEY]: next });
    return next;
  }, []);
  return [base, save] as const;
}

export function usePairing(): ConnectionState {
  const [state, setState] = useState<ConnectionState>({ status: "disconnected", updatedAt: 0 });
  useEffect(() => {
    chrome.storage.session.get(KEYS.state).then((r) => {
      if (r[KEYS.state]) setState(r[KEYS.state] as ConnectionState);
    });
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "session" && changes[KEYS.state]) {
        setState(changes[KEYS.state]?.newValue as ConnectionState);
      }
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  return state;
}

/** Lista de tarefas ao vivo: SSE para passos, refetch por evento e um poll leve de segurança. */
export function useRuns(base: string) {
  const api: TasksApi = useMemo(() => createTasksApi(base), [base]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [online, setOnline] = useState<boolean | null>(null);
  const [queue, setQueue] = useState<QueueSummary | null>(null);
  const [timeline, setTimeline] = useState<Record<string, StepEvent[]>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refresh = useCallback(async () => {
    try {
      setRuns(await api.listRuns());
      setOnline(true);
      // servidor mais antigo sem a fila: a linha simplesmente não aparece
      setQueue(await api.getQueue().catch(() => null));
    } catch {
      setOnline(false);
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    const poll = setInterval(refresh, 5000);
    const es = new EventSource(api.streamUrl);
    const later = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(refresh, 250);
    };
    const onStep = (e: MessageEvent) => {
      try {
        const ev = JSON.parse(e.data) as StepEvent;
        if (ev?.runId) setTimeline((t) => appendStep(t, ev));
      } catch {
        // evento malformado: o refetch abaixo recompõe o estado
      }
      later();
    };
    es.addEventListener("step", onStep as EventListener);
    es.onmessage = later;
    for (const name of ["run", "status", "question", "done"]) es.addEventListener(name, later);
    return () => {
      clearInterval(poll);
      clearTimeout(timer.current);
      es.close();
    };
  }, [api, refresh]);

  return { api, runs, online, queue, timeline, refresh };
}

/** "Animação do cursor" (ligada por padrão); desligar deixa o agente mais rápido. */
export function useCursorSetting() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    chrome.storage.local.get(CURSOR_KEY).then((r) => setOn(cursorEnabled(r[CURSOR_KEY])));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && changes[CURSOR_KEY])
        setOn(cursorEnabled(changes[CURSOR_KEY].newValue));
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  const toggle = () => {
    setOn(!on);
    void chrome.storage.local.set({ [CURSOR_KEY]: !on });
  };
  return { on, toggle };
}

/** Status da IA e perfil, para o onboarding. Só consulta quando o servidor responde. */
export function useSetup(base: string, online: boolean | null) {
  const [agent, setAgent] = useState<{ configured: boolean; model: string | null } | null>(null);
  const [profile, setProfile] = useState<{ homeCity?: unknown; skills?: unknown } | null>(null);
  useEffect(() => {
    if (!online) {
      setAgent(null);
      setProfile(null);
      return;
    }
    let alive = true;
    const load = async () => {
      const get = async (path: string) => {
        try {
          const r = await fetch(`${base}${path}`);
          return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
        } catch {
          return null;
        }
      };
      const [a, p] = await Promise.all([get("/api/agent/status"), get("/api/profile")]);
      if (!alive) return;
      if (a) setAgent({ configured: a.configured === true, model: (a.model as string) ?? null });
      if (p) setProfile(p);
    };
    void load();
    const t = setInterval(load, 6000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [base, online]);
  return { agent, profile };
}

/** Sites da tarefa ativa com envio automático ligado (para o selo). Só consulta enquanto ativa. */
export function useAutoSubmitDomains(base: string, tabs: number[], active: boolean): string[] {
  const [domains, setDomains] = useState<string[]>([]);
  const key = tabs.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` representa `tabs`
  useEffect(() => {
    if (!active || tabs.length === 0) {
      setDomains([]);
      return;
    }
    let alive = true;
    const load = async () => {
      const urls = await Promise.all(
        tabs.map((id) =>
          chrome.tabs
            .get(id)
            .then((t) => t.url ?? "")
            .catch(() => ""),
        ),
      );
      const found = await enabledDomains(urls, serverFetchAllowed(base));
      if (alive) setDomains(found);
    };
    void load();
    const t = setInterval(load, 6000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [base, key, active]);
  return domains;
}
