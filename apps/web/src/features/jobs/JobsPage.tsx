// Página Vagas: filtros, tabela paginada e gaveta de detalhes.
import { Group, Pagination, Paper, Text } from "@mantine/core";
import type { Job } from "@radar/contracts";
import type { JobFilter } from "@radar/core";
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { DEFAULT_PAGE_SIZE, parseJobFilter, serializeJobFilter } from "../../api/jobFilter";
import { PageHeader } from "../../components/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/QueryState";
import { useFacets } from "../../hooks/useFacets";
import { useJobs } from "../../hooks/useJobs";
import { FilterSidebar } from "./FilterSidebar";
import { JobDrawer } from "./JobDrawer";
import classes from "./JobsPage.module.css";
import { JobsTable } from "./JobsTable";

export function JobsPage() {
  const [params, setParams] = useSearchParams();
  const filter = useMemo(() => parseJobFilter(params), [params]);
  const [selected, setSelected] = useState<Job | null>(null);

  const facets = useFacets();
  const jobs = useJobs(filter);

  const applyFilter = useCallback(
    (next: JobFilter) => setParams(serializeJobFilter(next), { replace: true }),
    [setParams],
  );
  const onChange = (patch: Partial<JobFilter>) =>
    applyFilter({ ...filter, ...patch, offset: undefined });

  const total = jobs.data?.total ?? 0;
  const offset = filter.offset ?? 0;
  const page = Math.floor(offset / DEFAULT_PAGE_SIZE) + 1;
  const pages = Math.max(1, Math.ceil(total / DEFAULT_PAGE_SIZE));
  const hasFilters = serializeJobFilter({ ...filter, offset: undefined }).size > 0;

  return (
    <>
      <PageHeader
        title="Vagas"
        subtitle={
          jobs.data
            ? `${total} ${total === 1 ? "vaga encontrada" : "vagas encontradas"}`
            : "Vagas coletadas e pontuadas para o seu perfil"
        }
      />
      <div className={classes.layout}>
        <div className={classes.sidebar}>
          <FilterSidebar
            filter={filter}
            facets={facets.data}
            onChange={onChange}
            onReset={() => applyFilter({})}
          />
        </div>
        <Paper withBorder radius="md" className={classes.results}>
          {jobs.isPending ? (
            <LoadingState label="Carregando vagas..." />
          ) : jobs.isError ? (
            <div className={classes.pad}>
              <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
            </div>
          ) : jobs.data.items.length === 0 ? (
            <EmptyState
              title={hasFilters ? "Nenhuma vaga com esses filtros" : "Nenhuma vaga ainda"}
            >
              {hasFilters
                ? "Tente remover alguns filtros para ver mais resultados."
                : "Abra a página Coletar para buscar vagas nas fontes disponíveis."}
            </EmptyState>
          ) : (
            <>
              <JobsTable jobs={jobs.data.items} selectedId={selected?.id} onSelect={setSelected} />
              <Group justify="space-between" p="md" className={classes.footer}>
                <Text size="sm" c="#4a5260">
                  {offset + 1}–{Math.min(offset + DEFAULT_PAGE_SIZE, total)} de {total}
                </Text>
                <Pagination
                  total={pages}
                  value={page}
                  onChange={(p) => applyFilter({ ...filter, offset: (p - 1) * DEFAULT_PAGE_SIZE })}
                  size="sm"
                />
              </Group>
            </>
          )}
        </Paper>
      </div>
      <JobDrawer job={selected} onClose={() => setSelected(null)} />
    </>
  );
}
