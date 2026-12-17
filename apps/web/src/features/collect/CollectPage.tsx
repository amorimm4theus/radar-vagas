// Página Coletar: formulário de nova coleta e histórico das execuções.
import {
  Badge,
  Button,
  Checkbox,
  Grid,
  Group,
  NumberInput,
  Paper,
  Stack,
  Table,
  TagsInput,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPlayerPlay } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import type { RunResult, SourceResult } from "../../api/types";
import { PageHeader } from "../../components/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/QueryState";
import { Section } from "../../components/Section";
import { useRuns, useSources, useStartCollect } from "../../hooks/useCollect";
import { formatDateTime } from "../../lib/labels";

function SourceBadge({ id, result }: { id: string; result: SourceResult }) {
  if (result.blocked) {
    return (
      <Badge color="orange" variant="light" tt="none" style={{ overflow: "visible" }}>
        {id}: bloqueado — ação humana
      </Badge>
    );
  }
  if (result.error) {
    return (
      <Tooltip label={result.error}>
        <Badge color="red" variant="light" tt="none" style={{ overflow: "visible" }}>
          {id}: erro
        </Badge>
      </Tooltip>
    );
  }
  return (
    <Badge color="gray" variant="light" tt="none" style={{ overflow: "visible" }}>
      {id}: {result.found}
    </Badge>
  );
}

function RunResultCell({ result }: { result: RunResult | null }) {
  if (!result)
    return (
      <Text size="xs" c="dimmed">
        —
      </Text>
    );
  return (
    <Stack gap={4}>
      <Group gap={4}>
        {Object.entries(result.perSource).map(([id, r]) => (
          <SourceBadge key={id} id={id} result={r} />
        ))}
      </Group>
      <Text size="xs" c="#4a5260">
        {result.inserted} novas · {result.updated} atualizadas
      </Text>
    </Stack>
  );
}

export function CollectPage() {
  const sources = useSources();
  const runs = useRuns();
  const start = useStartCollect();

  const [keywords, setKeywords] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [limit, setLimit] = useState<number | string>(100);
  const [chosen, setChosen] = useState<string[] | null>(null);

  const enabled = sources.data?.filter((s) => s.enabled).map((s) => s.id) ?? [];
  useEffect(() => {
    if (chosen === null && sources.data) setChosen(enabled);
  }, [chosen, sources.data, enabled]);

  const submit = () => {
    start.mutate(
      {
        keywords,
        cities,
        remoteOnly,
        limit: typeof limit === "number" ? limit : 100,
        ...(chosen ? { sources: chosen } : {}),
      },
      {
        onSuccess: () =>
          notifications.show({
            color: "teal",
            title: "Coleta iniciada",
            message: "Acompanhe o andamento na página Logs.",
          }),
        onError: (e) =>
          e instanceof ApiError && e.status === 409
            ? notifications.show({
                color: "yellow",
                title: "Já existe uma coleta em andamento",
                message: "Aguarde a coleta atual terminar antes de iniciar outra.",
              })
            : notifications.show({
                color: "red",
                title: "Não foi possível iniciar",
                message: e.message,
              }),
      },
    );
  };

  return (
    <>
      <PageHeader title="Coletar" subtitle="Busque vagas novas nas fontes habilitadas" />
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Section title="Nova coleta">
            <TagsInput
              label="Palavras-chave"
              description="Pressione Enter para adicionar cada termo"
              placeholder="php, laravel, typescript"
              value={keywords}
              onChange={setKeywords}
              required
            />
            <TagsInput
              label="Cidades"
              placeholder="Curitiba, Florianópolis"
              value={cities}
              onChange={setCities}
            />
            <Checkbox
              label="Somente vagas remotas"
              checked={remoteOnly}
              onChange={(e) => setRemoteOnly(e.currentTarget.checked)}
            />
            <NumberInput
              label="Limite de vagas"
              min={1}
              max={500}
              value={limit}
              onChange={setLimit}
            />
            <Checkbox.Group label="Fontes" value={chosen ?? []} onChange={setChosen}>
              <Stack gap={6} mt={6}>
                {sources.isPending && (
                  <Text size="sm" c="dimmed">
                    Carregando fontes...
                  </Text>
                )}
                {sources.isError && (
                  <Text size="sm" c="red">
                    Não foi possível listar as fontes.
                  </Text>
                )}
                {sources.data?.map((s) => (
                  <Checkbox
                    key={s.id}
                    value={s.id}
                    label={s.enabled ? s.label : `${s.label} (desabilitada)`}
                    disabled={!s.enabled}
                  />
                ))}
              </Stack>
            </Checkbox.Group>
            <Button
              leftSection={<IconPlayerPlay size={16} />}
              onClick={submit}
              loading={start.isPending}
              disabled={keywords.length === 0}
            >
              Iniciar coleta
            </Button>
          </Section>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 7 }}>
          <Paper withBorder radius="md">
            <Title order={4} p="lg" pb="xs">
              Histórico
            </Title>
            {runs.isPending ? (
              <LoadingState />
            ) : runs.isError ? (
              <Stack p="lg">
                <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />
              </Stack>
            ) : runs.data.length === 0 ? (
              <EmptyState title="Nenhuma coleta ainda">
                Inicie a primeira coleta no formulário ao lado.
              </EmptyState>
            ) : (
              <Table.ScrollContainer minWidth={520}>
                <Table verticalSpacing="sm" aria-label="Histórico de coletas">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Início</Table.Th>
                      <Table.Th>Busca</Table.Th>
                      <Table.Th>Estado</Table.Th>
                      <Table.Th>Resultado</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {runs.data.map((r) => (
                      <Table.Tr key={r.id}>
                        <Table.Td>
                          <Text size="sm">{formatDateTime(r.startedAt)}</Text>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">{r.query.keywords?.join(", ") ?? "—"}</Text>
                          {r.query.cities && r.query.cities.length > 0 && (
                            <Text size="xs" c="#4a5260">
                              {r.query.cities.join(", ")}
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          {r.finishedAt ? (
                            <Badge color="green" variant="light" style={{ overflow: "visible" }}>
                              Concluída
                            </Badge>
                          ) : (
                            <Badge color="accent" variant="light" style={{ overflow: "visible" }}>
                              Em andamento
                            </Badge>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <RunResultCell result={r.result} />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            )}
          </Paper>
        </Grid.Col>
      </Grid>
    </>
  );
}
