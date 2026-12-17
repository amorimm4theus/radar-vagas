// Página Agente: tarefas, perguntas, fila de candidaturas e notas por site.
import { Alert, Badge, Code, Grid, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { Link } from "react-router";
import { PageHeader } from "../../components/PageHeader";
import { ErrorState, LoadingState } from "../../components/QueryState";
import {
  useAgentRuns,
  useAgentStatus,
  useAgentStream,
  useAnswerAgentRun,
  useStartAgentRun,
  useStopAgentRun,
} from "../../hooks/useAgent";
import { ApplyQueuePanel } from "./ApplyQueuePanel";
import { SiteNotes } from "./SiteNotes";
import { TaskCard } from "./TaskCard";
import { TaskForm } from "./TaskForm";

const ENV_EXAMPLE = `LLM_BASE_URL=http://localhost:20128/v1   # 9router
LLM_API_KEY=...
LLM_MODEL_LARGE=...
LLM_MODEL_SMALL=...`;

export function AgentPage() {
  const status = useAgentStatus();
  const runs = useAgentRuns();
  const start = useStartAgentRun();
  const answer = useAnswerAgentRun();
  const stop = useStopAgentRun();
  useAgentStream();

  if (status.isPending) return <LoadingState />;
  if (status.isError)
    return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  const s = status.data;

  return (
    <>
      <PageHeader
        title="Agente"
        subtitle="Peça tarefas em linguagem natural e acompanhe várias ao mesmo tempo"
      />
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack gap="lg">
            <Paper withBorder p="lg" radius="md">
              <Stack gap="sm">
                <Title order={4}>Status</Title>
                <Group gap="sm">
                  {s.configured ? (
                    <Badge color="green" variant="light" size="lg" tt="none">
                      IA configurada · {s.model}
                      {s.baseURL ? ` · ${s.baseURL}` : ""}
                    </Badge>
                  ) : (
                    <Badge color="yellow" variant="light" size="lg" tt="none">
                      IA não configurada
                    </Badge>
                  )}
                  <Badge
                    color={s.browserConnected ? "green" : "gray"}
                    variant="light"
                    size="lg"
                    tt="none"
                  >
                    {s.browserConnected ? "Navegador conectado" : "Navegador desconectado"}
                  </Badge>
                </Group>
                {!s.browserConnected && (
                  <Text size="sm">
                    Conecte a extensão na página <Link to="/extensao">Extensão</Link>.
                  </Text>
                )}
                {!s.configured && (
                  <Alert
                    color="yellow"
                    icon={<IconAlertTriangle size={18} />}
                    title="Configure a IA"
                  >
                    <Text size="sm" mb="xs">
                      Adicione estas variáveis ao arquivo <Code>.env</Code> e reinicie o servidor:
                    </Text>
                    <Code block>{ENV_EXAMPLE}</Code>
                  </Alert>
                )}
              </Stack>
            </Paper>

            <TaskForm
              configured={s.configured}
              starting={start.isPending}
              onStart={(task) => start.mutate(task)}
            />

            <ApplyQueuePanel disabled={!s.configured || !s.browserConnected} />

            <Text size="xs" c="dimmed">
              Por padrão o agente não clica em Enviar: preenche e destaca o botão para você revisar.
              O envio automático só acontece se você ligar o modo no Perfil.
            </Text>
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 7 }}>
          <Stack gap="lg">
            <Stack gap="md">
              <Title order={4}>Tarefas</Title>
              {runs.isError ? (
                <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />
              ) : !runs.data || runs.data.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Nenhuma tarefa ainda.
                </Text>
              ) : (
                runs.data.map((r) => (
                  <TaskCard
                    key={r.id}
                    run={r}
                    answering={answer.isPending && answer.variables?.runId === r.id}
                    stopping={stop.isPending && stop.variables === r.id}
                    onAnswer={(runId, a) => answer.mutate({ runId, answer: a })}
                    onStop={(id) => stop.mutate(id)}
                  />
                ))
              )}
            </Stack>
            <SiteNotes />
          </Stack>
        </Grid.Col>
      </Grid>
    </>
  );
}
