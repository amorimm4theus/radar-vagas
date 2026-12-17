// Gaveta de detalhes da vaga: metadados, motivos da nota, status/anotações e descrição.
import {
  Anchor,
  Badge,
  Button,
  Divider,
  Drawer,
  Group,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import type { ApplicationStatus, Job } from "@radar/contracts";
import { IconExternalLink } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { ScoreBadge } from "../../components/ScoreBadge";
import { ScoreReasonsList } from "../../components/ScoreReasonsList";
import { useUpdateJob } from "../../hooks/useJobs";
import {
  ALL_STATUSES,
  formatDateTime,
  formatLocation,
  formatSalary,
  MODE_LABEL,
  STATUS_LABEL,
} from "../../lib/labels";

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Text size="xs" c="#4a5260" tt="uppercase" fw={600}>
        {label}
      </Text>
      <Text size="sm" component="div">
        {children}
      </Text>
    </div>
  );
}

function JobMeta({ job }: { job: Job }) {
  return (
    <SimpleGrid cols={2} spacing="sm">
      <Meta label="Modo">{MODE_LABEL[job.mode]}</Meta>
      <Meta label="Local">{formatLocation(job)}</Meta>
      <Meta label="Salário">{formatSalary(job.salary) ?? "Não informado"}</Meta>
      <Meta label="Contrato">{job.contract ?? "—"}</Meta>
      <Meta label="Fonte">{job.source}</Meta>
      <Meta label="Publicada em">{formatDateTime(job.publishedAt)}</Meta>
      <Meta label="Coletada em">{formatDateTime(job.collectedAt)}</Meta>
      <Meta label="Sinais">
        {job.relocation || job.beachCity ? (
          <Group gap={4}>
            {job.relocation && <Badge variant="light">🚚 Mudança</Badge>}
            {job.beachCity && <Badge variant="light">🏖️ Praia</Badge>}
          </Group>
        ) : (
          "—"
        )}
      </Meta>
    </SimpleGrid>
  );
}

/** Status e anotações da candidatura; só habilita salvar quando algo mudou. */
function StatusEditor({ job }: { job: Job }) {
  const update = useUpdateJob();
  const [status, setStatus] = useState<ApplicationStatus>(job.status);
  const [notes, setNotes] = useState(job.notes);

  useEffect(() => {
    setStatus(job.status);
    setNotes(job.notes);
  }, [job]);

  const dirty = status !== job.status || notes !== job.notes;

  const save = () =>
    update.mutate(
      { id: job.id, status, notes },
      {
        onSuccess: () => notifications.show({ color: "teal", message: "Vaga atualizada." }),
        onError: (e) =>
          notifications.show({ color: "red", title: "Falha ao salvar", message: e.message }),
      },
    );

  return (
    <Stack gap="xs">
      <Select
        label="Status da candidatura"
        data={ALL_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
        value={status}
        onChange={(v) => v && setStatus(v as ApplicationStatus)}
        allowDeselect={false}
      />
      <Textarea
        label="Anotações"
        autosize
        minRows={3}
        maxRows={8}
        value={notes}
        onChange={(e) => setNotes(e.currentTarget.value)}
      />
      <Group justify="flex-end">
        <Button variant="light" onClick={save} loading={update.isPending} disabled={!dirty}>
          Salvar alterações
        </Button>
      </Group>
    </Stack>
  );
}

interface Props {
  job: Job | null;
  onClose: () => void;
}

export function JobDrawer({ job, onClose }: Props) {
  return (
    <Drawer
      opened={job !== null}
      onClose={onClose}
      position="right"
      size="lg"
      padding="lg"
      title={
        <Text fw={650} size="sm" c="#4a5260">
          Detalhes da vaga
        </Text>
      }
    >
      {job && (
        <Stack gap="md">
          <Stack gap={4}>
            <Group gap="xs">
              <ScoreBadge score={job.score} />
              <Title order={3}>{job.title}</Title>
            </Group>
            <Text c="#4a5260">{job.company}</Text>
          </Stack>

          <Button
            component="a"
            href={job.url}
            target="_blank"
            rel="noopener noreferrer"
            leftSection={<IconExternalLink size={16} />}
            fullWidth
          >
            Abrir vaga
          </Button>

          <JobMeta job={job} />

          {job.techs.length > 0 && (
            <Group gap={4}>
              {job.techs.map((t) => (
                <Badge key={t} variant="outline" color="gray" tt="none" radius="sm">
                  {t}
                </Badge>
              ))}
            </Group>
          )}

          <Divider />

          <ScoreReasonsList reasons={job.scoreReasons} />

          <Divider />

          <StatusEditor job={job} />

          <Divider label="Descrição" labelPosition="left" />
          {job.description ? (
            <Text size="sm" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {job.description}
            </Text>
          ) : (
            <Text size="sm" c="dimmed">
              Sem descrição coletada.{" "}
              <Anchor href={job.url} target="_blank" rel="noopener noreferrer" size="sm">
                Veja na página da vaga.
              </Anchor>
            </Text>
          )}
        </Stack>
      )}
    </Drawer>
  );
}
