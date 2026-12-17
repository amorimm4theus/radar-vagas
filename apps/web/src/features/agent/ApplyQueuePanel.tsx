// Painel da fila de candidaturas automáticas.
import {
  Alert,
  Badge,
  Button,
  Group,
  NumberInput,
  Paper,
  Progress,
  Slider,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";
import type { QueueItemState, QueueStatus } from "../../api/client";
import { useApplyQueue, useStartApplyQueue, useStopApplyQueue } from "../../hooks/useAgent";

const STATE_LABEL: Record<QueueItemState, { text: string; color: string }> = {
  queued: { text: "na fila", color: "gray" },
  running: { text: "aplicando", color: "blue" },
  submitted: { text: "enviada", color: "green" },
  awaiting_review: { text: "aguardando você", color: "yellow" },
  failed: { text: "falhou", color: "red" },
  cancelled: { text: "cancelada", color: "gray" },
};

export function queueSummary(q: QueueStatus): string {
  return `${q.done} de ${q.total} · ${q.submitted} enviadas · ${q.awaitingReview} para revisar · ${q.failed} com falha`;
}

/** "Aplicar em lote": candidaturas automáticas às vagas novas compatíveis (modo volume). */
export function ApplyQueuePanel({ disabled }: { disabled?: boolean }) {
  const queue = useApplyQueue();
  const start = useStartApplyQueue();
  const stop = useStopApplyQueue();
  const [minScore, setMinScore] = useState(60);
  const [max, setMax] = useState<number>(10);
  const q = queue.data;
  const running = q?.state === "running";
  const paused = q?.state === "paused";

  return (
    <Paper withBorder p="lg" radius="md">
      <Stack gap="sm">
        <Title order={4}>Aplicar em lote</Title>
        <Text size="xs" c="dimmed">
          Candidata às vagas novas dos ATS conhecidos, da maior nota para a menor, até 3 ao mesmo
          tempo. Envia sozinho se o modo volume estiver ligado no perfil; senão deixa para você
          revisar. LinkedIn e Indeed ficam de fora e, em CAPTCHA, a fila pausa.
        </Text>
        <Text size="sm" fw={500}>
          Nota mínima: {minScore}
        </Text>
        <Slider
          aria-label="Nota mínima da fila"
          min={0}
          max={100}
          value={minScore}
          onChange={setMinScore}
          disabled={running}
        />
        <NumberInput
          label="Máximo de vagas"
          min={1}
          max={100}
          value={max}
          onChange={(v) => setMax(typeof v === "number" ? v : 10)}
          disabled={running}
          maw={200}
        />
        <Group>
          <Button
            loading={start.isPending}
            disabled={disabled || running}
            onClick={() => start.mutate({ minScore, max, ...(paused ? { resume: true } : {}) })}
          >
            {paused ? "Retomar fila" : "Iniciar fila"}
          </Button>
          <Button
            variant="default"
            color="red"
            disabled={!running}
            loading={stop.isPending}
            onClick={() => stop.mutate()}
          >
            Parar
          </Button>
        </Group>
        {q && q.total > 0 && (
          <Stack gap="xs">
            <Progress value={(q.done / q.total) * 100} />
            <Text size="sm">{queueSummary(q)}</Text>
          </Stack>
        )}
        {q?.state === "paused" && (
          <Alert color="yellow" icon={<IconAlertTriangle size={18} />} title="Fila pausada">
            {q.reason ?? "Bloqueio detectado. Resolva na aba e inicie a fila de novo."}
          </Alert>
        )}
        {q?.state === "done" && q.total === 0 && q.reason && (
          <Text size="sm" c="dimmed">
            {q.reason}
          </Text>
        )}
        {q?.items.map((i) => (
          <Group key={i.jobId} justify="space-between" wrap="nowrap" gap="xs">
            <Text size="sm" lineClamp={1}>
              {i.title} · {i.company} · {i.score}
            </Text>
            <Badge color={STATE_LABEL[i.state].color} variant="light" tt="none">
              {STATE_LABEL[i.state].text}
            </Badge>
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}
