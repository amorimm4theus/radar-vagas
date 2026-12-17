// Hooks da lista de vagas e da atualização de uma vaga.
import type { ApplicationStatus } from "@radar/contracts";
import type { JobFilter } from "@radar/core";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listJobs, updateJob } from "../api/client";
import { DEFAULT_PAGE_SIZE, serializeJobFilter } from "../api/jobFilter";
import { keys } from "../api/keys";

export function useJobs(filter: JobFilter, limit = DEFAULT_PAGE_SIZE) {
  const q = `${serializeJobFilter(filter).toString()}|${limit}`;
  return useQuery({
    queryKey: keys.jobList(q),
    queryFn: () => listJobs(filter, limit),
    placeholderData: keepPreviousData,
  });
}

export function useUpdateJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string; status: ApplicationStatus; notes?: string }) =>
      updateJob(id, data),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.jobs });
      void qc.invalidateQueries({ queryKey: keys.facets });
    },
  });
}
