// Hooks da coleta: fontes, histórico e início de coleta.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRuns, getSources, startCollect } from "../api/client";
import { keys } from "../api/keys";

export const useSources = () => useQuery({ queryKey: keys.sources, queryFn: getSources });

export const useRuns = () =>
  useQuery({
    queryKey: keys.runs,
    queryFn: getRuns,
    refetchInterval: (q) => (q.state.data?.some((r) => !r.finishedAt) ? 3000 : 15000),
  });

export function useStartCollect() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: startCollect,
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.runs }),
  });
}
