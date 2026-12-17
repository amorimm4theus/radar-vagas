import { Badge, Box, Button, Collapse, Group, Paper, Stack, Text } from "@mantine/core";
import { IconChevronDown, IconChevronRight, IconPlayerStop } from "@tabler/icons-react";
import { useState } from "react";
import type { AgentAnswer, AgentRun } from "../../api/types";
import { useAgentRunDetail } from "../../hooks/useAgent";
import { formatDateTime } from "../../lib/labels";
import { AGENT_STATUS_COLOR, agentStatusLabel, formatTokens } from "./labels";
import { QuestionCard } from "./QuestionCard";
import { isActiveRun, runTokens } from "./runs";

interface Props {
  run: AgentRun;
  onAnswer: (runId: string, a: AgentAnswer) => void;
  onStop: (runId: string) => void;
  answering?: boolean;
  stopping?: boolean;
}

function Timeline({ id }: { id: string }) {
  const detail = useAgentRunDetail(id, true);
  const events = detail.data?.events ?? [];
  return (
    <Box bg="#0f141d" p="sm" mah={260} style={{ overflow: "auto", borderRadius: 8 }}>
      {events.length === 0 ? (
        <Text size="sm" c="gray.5">
          {detail.isPending ? "Carregando…" : "Sem eventos ainda."}
        </Text>
      ) : (
        events.map((e, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: linha do tempo só cresce no fim; eventos repetidos são legítimos
          <Group key={`${i}-${e.at}-${e.step}`} gap="sm" wrap="nowrap" align="flex-start" py={2}>
            <Text ff="monospace" size="xs" c="gray.5" style={{ flex: "0 0 68px" }}>
              {new Date(e.at).toLocaleTimeString("pt-BR")}
            </Text>
            <Text size="sm" c="gray.2" style={{ wordBreak: "break-word" }}>
              #{e.step} {e.text}
            </Text>
          </Group>
        ))
      )}
    </Box>
  );
}

export function TaskCard({ run, onAnswer, onStop, answering, stopping }: Props) {
  const [open, setOpen] = useState(false);
  const active = isActiveRun(run);
  const current = run.lastText ?? (active ? "Trabalhando…" : run.summary || "Sem resumo.");

  return (
    <Paper withBorder radius="md" p="md" data-testid="task-card">
      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Badge color={AGENT_STATUS_COLOR[run.status] ?? "gray"} variant="light">
            {agentStatusLabel(run.status)}
          </Badge>
          {active && (
            <Button
              size="compact-sm"
              color="red"
              variant="light"
              leftSection={<IconPlayerStop size={14} />}
              loading={stopping}
              onClick={() => onStop(run.id)}
            >
              Parar
            </Button>
          )}
        </Group>
        <Text fw={500}>{run.task}</Text>
        <Text size="sm" c="dimmed">
          {current}
        </Text>
        <Text size="xs" c="dimmed">
          {run.steps} passos · {formatTokens(runTokens(run))} tokens ·{" "}
          {formatDateTime(run.startedAt)}
        </Text>
        {run.question && (
          <QuestionCard
            key={run.question.id}
            question={run.question}
            loading={answering}
            onAnswer={(a) => onAnswer(run.id, a)}
          />
        )}
        <Button
          variant="subtle"
          size="compact-sm"
          w="fit-content"
          leftSection={open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          onClick={() => setOpen((v) => !v)}
        >
          Linha do tempo
        </Button>
        <Collapse expanded={open}>{open && <Timeline id={run.id} />}</Collapse>
      </Stack>
    </Paper>
  );
}
