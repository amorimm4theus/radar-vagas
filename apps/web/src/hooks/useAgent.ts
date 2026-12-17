// Hooks do agente: status, tarefas, respostas e stream SSE.
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  AGENT_STREAM_URL,
  ApiError,
  answerAgentRun,
  deleteSiteNote,
  getAgentRun,
  getAgentRuns,
  getAgentStatus,
  getApplyQueue,
  getExtensionStatus,
  getExtensionToken,
  getSiteNotes,
  startAgentRun,
  startApplyQueue,
  stopAgentRun,
  stopApplyQueue,
} from "../api/client";
import { keys } from "../api/keys";
import type { AgentAnswer, AgentRun, AgentRunDetail } from "../api/types";
import {
  applyStepToDetail,
  applyStepToList,
  parseStepEvent,
  shouldRefreshRuns,
} from "../features/agent/runs";

export const useAgentStatus = () =>
  useQuery({
    queryKey: keys.agent,
    queryFn: getAgentStatus,
    staleTime: 0,
    refetchInterval: 10000,
  });

export const useExtensionStatus = () =>
  useQuery({
    queryKey: keys.extensionStatus,
    queryFn: getExtensionStatus,
    staleTime: 0,
    refetchInterval: 3000,
  });

export const useExtensionToken = () =>
  useQuery({ queryKey: keys.extensionToken, queryFn: getExtensionToken });

export const RUN_LIMIT_MESSAGE = "Já há 3 tarefas rodando";

/** Mensagem amigável para falha ao iniciar uma tarefa (429 = limite de concorrência). */
export function startErrorMessage(e: Error): string {
  return e instanceof ApiError && e.status === 429 ? RUN_LIMIT_MESSAGE : e.message;
}

const fail = (title: string) => (e: Error) =>
  notifications.show({ color: "red", title, message: e.message });

export const useAgentRuns = () =>
  useQuery({
    queryKey: keys.agentRuns,
    queryFn: getAgentRuns,
    staleTime: 0,
    refetchInterval: 5000,
  });

export const useAgentRunDetail = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: keys.agentRun(id),
    queryFn: () => getAgentRun(id),
    enabled,
    staleTime: 0,
    refetchInterval: enabled ? 5000 : false,
  });

/** Uma única conexão SSE; atualiza o cache por runId. */
export function useAgentStream() {
  const qc = useQueryClient();
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource(AGENT_STREAM_URL);
    es.addEventListener("step", (m) => {
      const ev = parseStepEvent((m as MessageEvent<string>).data);
      if (!ev) return;
      qc.setQueryData<AgentRun[]>(keys.agentRuns, (cur) => applyStepToList(cur, ev));
      qc.setQueryData<AgentRunDetail>(keys.agentRun(ev.runId), (cur) => applyStepToDetail(cur, ev));
      if (shouldRefreshRuns(ev.kind)) void qc.invalidateQueries({ queryKey: keys.agentRuns });
    });
    return () => es.close();
  }, [qc]);
}

export function useStartAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: startAgentRun,
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.agentRuns }),
    onError: (e: Error) =>
      notifications.show({
        color: e instanceof ApiError && e.status === 429 ? "yellow" : "red",
        title:
          e instanceof ApiError && e.status === 429
            ? RUN_LIMIT_MESSAGE
            : "Não foi possível iniciar o agente",
        message:
          e instanceof ApiError && e.status === 429
            ? "Aguarde uma terminar ou pare alguma."
            : startErrorMessage(e),
      }),
  });
}

export function useAnswerAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, answer }: { runId: string; answer: AgentAnswer }) =>
      answerAgentRun(runId, answer),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.agentRuns }),
    onError: fail("Não foi possível enviar a resposta"),
  });
}

export function useStopAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: stopAgentRun,
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.agentRuns }),
    onError: fail("Não foi possível parar a tarefa"),
  });
}

export const useSiteNotes = () =>
  useQuery({ queryKey: keys.siteNotes, queryFn: () => getSiteNotes() });

export function useDeleteSiteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: deleteSiteNote,
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.siteNotes }),
    onError: fail("Não foi possível apagar a anotação"),
  });
}

/** Atualiza a cada 2 s enquanto a fila roda; parada, só ao focar. */
export const useApplyQueue = () =>
  useQuery({
    queryKey: keys.applyQueue,
    queryFn: getApplyQueue,
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.state === "running" ? 2000 : 15000),
  });

export function useStartApplyQueue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: startApplyQueue,
    onSuccess: (data) => qc.setQueryData(keys.applyQueue, data),
    onError: fail("Não foi possível iniciar a fila"),
  });
}

export function useStopApplyQueue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: stopApplyQueue,
    onSuccess: (data) => qc.setQueryData(keys.applyQueue, data),
    onError: fail("Não foi possível parar a fila"),
  });
}
