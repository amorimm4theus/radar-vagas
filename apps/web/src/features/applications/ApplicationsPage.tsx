// Página Candidaturas: vagas agrupadas por status.
import {
  ActionIcon,
  Badge,
  Box,
  Card,
  Collapse,
  Group,
  Menu,
  Paper,
  ScrollArea,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import type { ApplicationStatus, Job } from "@radar/contracts";
import { IconChevronDown, IconChevronRight, IconDots, IconExternalLink } from "@tabler/icons-react";
import { useMemo } from "react";
import { PageHeader } from "../../components/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/QueryState";
import { ScoreBadge } from "../../components/ScoreBadge";
import { useJobs, useUpdateJob } from "../../hooks/useJobs";
import { ALL_STATUSES, STATUS_COLOR, STATUS_LABEL } from "../../lib/labels";

const BOARD: ApplicationStatus[] = ["enviada", "processo", "entrevista", "oferta"];
const CLOSED: ApplicationStatus[] = ["eliminada", "descartada"];
const TRACKED = [...BOARD, ...CLOSED];

function JobCard({ job }: { job: Job }) {
  const update = useUpdateJob();
  const move = (status: ApplicationStatus) =>
    update.mutate(
      { id: job.id, status },
      {
        onSuccess: () =>
          notifications.show({ color: "teal", message: `Movida para "${STATUS_LABEL[status]}".` }),
        onError: (e) =>
          notifications.show({ color: "red", title: "Falha ao mover", message: e.message }),
      },
    );
  return (
    <Card withBorder padding="sm" radius="md">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Box miw={0}>
          <Text fw={600} size="sm" lineClamp={2}>
            {job.title}
          </Text>
          <Text size="xs" c="#4a5260">
            {job.company}
          </Text>
        </Box>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" aria-label={`Ações para ${job.title}`}>
              <IconDots size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>Mover para</Menu.Label>
            {ALL_STATUSES.filter((s) => s !== job.status).map((s) => (
              <Menu.Item key={s} onClick={() => move(s)}>
                {STATUS_LABEL[s]}
              </Menu.Item>
            ))}
            <Menu.Divider />
            <Menu.Item
              component="a"
              href={job.url}
              target="_blank"
              rel="noopener noreferrer"
              leftSection={<IconExternalLink size={14} />}
            >
              Abrir vaga
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Group>
      <Group justify="space-between" mt={8}>
        <ScoreBadge score={job.score} />
        {job.notes && (
          <Text size="xs" c="dimmed" lineClamp={1} maw={140}>
            {job.notes}
          </Text>
        )}
      </Group>
    </Card>
  );
}

function Column({ status, jobs }: { status: ApplicationStatus; jobs: Job[] }) {
  return (
    <Paper bg="gray.0" p="sm" radius="md" w={280} style={{ flex: "0 0 280px" }}>
      <Group justify="space-between" mb="sm">
        <Text fw={650} size="sm">
          {STATUS_LABEL[status]}
        </Text>
        <Badge color={STATUS_COLOR[status]} variant="light">
          {jobs.length}
        </Badge>
      </Group>
      <Stack gap="xs">
        {jobs.length === 0 ? (
          <Text size="xs" c="dimmed" ta="center" py="md">
            Nenhuma vaga
          </Text>
        ) : (
          jobs.map((j) => <JobCard key={j.id} job={j} />)
        )}
      </Stack>
    </Paper>
  );
}

function ClosedSection({ status, jobs }: { status: ApplicationStatus; jobs: Job[] }) {
  const [open, { toggle }] = useDisclosure(false);
  return (
    <Paper withBorder p="sm" radius="md">
      <UnstyledButton onClick={toggle} aria-expanded={open} w="100%">
        <Group gap={6}>
          {open ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
          <Text fw={600} size="sm">
            {STATUS_LABEL[status]}
          </Text>
          <Badge color={STATUS_COLOR[status]} variant="light">
            {jobs.length}
          </Badge>
        </Group>
      </UnstyledButton>
      <Collapse expanded={open}>
        <Stack gap="xs" mt="sm">
          {jobs.length === 0 ? (
            <Text size="xs" c="dimmed">
              Nenhuma vaga
            </Text>
          ) : (
            jobs.map((j) => <JobCard key={j.id} job={j} />)
          )}
        </Stack>
      </Collapse>
    </Paper>
  );
}

export function ApplicationsPage() {
  const jobs = useJobs({ status: TRACKED, sort: "score" }, 200);
  const byStatus = useMemo(() => {
    const map = new Map<ApplicationStatus, Job[]>(TRACKED.map((s) => [s, []]));
    for (const j of jobs.data?.items ?? []) map.get(j.status)?.push(j);
    return map;
  }, [jobs.data]);

  return (
    <>
      <PageHeader
        title="Candidaturas"
        subtitle="Acompanhe cada candidatura do envio até a oferta"
      />
      {jobs.isPending ? (
        <LoadingState label="Carregando candidaturas..." />
      ) : jobs.isError ? (
        <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
      ) : jobs.data.items.length === 0 ? (
        <EmptyState title="Nenhuma candidatura ainda">
          Mude o status de uma vaga para "Enviada" na página Vagas e ela aparecerá aqui.
        </EmptyState>
      ) : (
        <Stack gap="lg">
          <ScrollArea type="auto" offsetScrollbars>
            <Group align="flex-start" wrap="nowrap" gap="md" pb="xs">
              {BOARD.map((s) => (
                <Column key={s} status={s} jobs={byStatus.get(s) ?? []} />
              ))}
            </Group>
          </ScrollArea>
          <Stack gap="xs">
            {CLOSED.map((s) => (
              <ClosedSection key={s} status={s} jobs={byStatus.get(s) ?? []} />
            ))}
          </Stack>
        </Stack>
      )}
    </>
  );
}
