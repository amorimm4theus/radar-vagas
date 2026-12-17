// Página Logs: eventos ao vivo com filtro por escopo.
import {
  Badge,
  Box,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Select,
  Switch,
  Text,
} from "@mantine/core";
import type { LogEvent } from "@radar/contracts";
import { IconPlayerPause, IconPlayerPlay, IconTrash } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { EmptyState } from "../../components/QueryState";
import { useLogStream } from "../../hooks/useLogStream";

const LEVEL_COLOR: Record<LogEvent["level"], string> = {
  debug: "gray",
  info: "accent",
  warn: "yellow",
  error: "red",
};

const ORDER: Record<LogEvent["level"], number> = { debug: 0, info: 1, warn: 2, error: 3 };

const STATE_LABEL = {
  connecting: "Conectando...",
  live: "Ao vivo",
  offline: "Desconectado",
} as const;
const STATE_COLOR = { connecting: "yellow", live: "green", offline: "red" } as const;

const time = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString("pt-BR");
};

export function LogsPage() {
  const { entries, state, error, clear } = useLogStream();
  const [minLevel, setMinLevel] = useState<LogEvent["level"]>("debug");
  const [scope, setScope] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [frozen, setFrozen] = useState<LogEvent[]>([]);
  const [autoScroll, setAutoScroll] = useState(true);
  const endRef = useRef<HTMLDivElement>(null);

  const source = paused ? frozen : entries;
  const scopes = useMemo(() => [...new Set(entries.map((e) => e.scope))].sort(), [entries]);
  const visible = useMemo(
    () => source.filter((e) => ORDER[e.level] >= ORDER[minLevel] && (!scope || e.scope === scope)),
    [source, minLevel, scope],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: rola ao fim quando chegam linhas novas
  useEffect(() => {
    if (autoScroll && !paused) endRef.current?.scrollIntoView({ block: "end" });
  }, [visible.length, autoScroll, paused]);

  const togglePause = () => {
    if (!paused) setFrozen(entries);
    setPaused((p) => !p);
  };

  return (
    <>
      <PageHeader
        title="Logs"
        subtitle="Acompanhe em tempo real o que o servidor está fazendo"
        actions={
          <Badge color={STATE_COLOR[state]} variant="light" size="lg">
            {STATE_LABEL[state]}
          </Badge>
        }
      />
      <Group mb="md" gap="md" align="flex-end" wrap="wrap">
        <div>
          <Text size="sm" fw={500} mb={4}>
            Nível mínimo
          </Text>
          <SegmentedControl
            size="xs"
            value={minLevel}
            onChange={(v) => setMinLevel(v as LogEvent["level"])}
            data={["debug", "info", "warn", "error"]}
          />
        </div>
        <Select
          label="Escopo"
          placeholder="Todos"
          data={scopes}
          value={scope}
          onChange={setScope}
          clearable
          w={180}
        />
        <Button
          variant="light"
          onClick={togglePause}
          leftSection={paused ? <IconPlayerPlay size={16} /> : <IconPlayerPause size={16} />}
        >
          {paused ? "Retomar" : "Pausar"}
        </Button>
        <Switch
          label="Rolar automaticamente"
          checked={autoScroll}
          onChange={(e) => setAutoScroll(e.currentTarget.checked)}
        />
        <Button variant="subtle" color="gray" onClick={clear} leftSection={<IconTrash size={16} />}>
          Limpar
        </Button>
      </Group>

      <Paper
        withBorder
        radius="md"
        bg="#0f141d"
        p="sm"
        h="calc(100vh - 260px)"
        mih={300}
        style={{ overflow: "auto" }}
      >
        {error && (
          <Text c="red.3" size="sm" ff="monospace" mb="xs">
            {error}
          </Text>
        )}
        {visible.length === 0 ? (
          <EmptyState title="Nenhum log para mostrar">
            {state === "offline"
              ? "Sem conexão com o servidor."
              : "Os eventos aparecerão aqui assim que chegarem."}
          </EmptyState>
        ) : (
          visible.map((e, i) => (
            <Group key={e.id ?? `${e.at}-${i}`} gap="sm" wrap="nowrap" align="flex-start" py={2}>
              <Text ff="monospace" size="xs" c="gray.5" style={{ flex: "0 0 68px" }}>
                {time(e.at)}
              </Text>
              <Badge
                color={LEVEL_COLOR[e.level]}
                variant="filled"
                size="xs"
                w={52}
                style={{ flex: "0 0 52px" }}
              >
                {e.level}
              </Badge>
              <Text ff="monospace" size="xs" c="brand.3" style={{ flex: "0 0 96px" }} truncate>
                {e.scope}
              </Text>
              <Text ff="monospace" size="xs" c="gray.1" style={{ wordBreak: "break-word" }}>
                {e.message}
              </Text>
            </Group>
          ))
        )}
        <Box ref={endRef} />
      </Paper>
    </>
  );
}
