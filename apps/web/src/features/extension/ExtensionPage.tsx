// Página Extensão: conexão, token e passo a passo de instalação.
import {
  Badge,
  Button,
  Code,
  CopyButton,
  Group,
  List,
  Paper,
  Stack,
  Stepper,
  Text,
  Title,
} from "@mantine/core";
import { IconCheck, IconCopy, IconPlugConnected, IconPlugConnectedX } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { PageHeader } from "../../components/PageHeader";
import { ErrorState, LoadingState } from "../../components/QueryState";
import { useExtensionStatus, useExtensionToken } from "../../hooks/useAgent";
import { TokenBox } from "./TokenBox";

function CopyText({ value, label }: { value: string; label: string }) {
  return (
    <CopyButton value={value}>
      {({ copied, copy }) => (
        <Button
          size="compact-xs"
          variant="light"
          onClick={copy}
          leftSection={copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
        >
          {copied ? "Copiado" : label}
        </Button>
      )}
    </CopyButton>
  );
}

const STEPS: { label: string; body: ReactNode }[] = [
  {
    label: "Abrir extensões",
    body: (
      <Group gap="xs">
        <Text size="sm">
          Abra <Code>chrome://extensions</Code> numa nova aba.
        </Text>
        <CopyText value="chrome://extensions" label="Copiar endereço" />
      </Group>
    ),
  },
  {
    label: "Modo do desenvolvedor",
    body: <Text size="sm">Ative "Modo do desenvolvedor" (canto superior direito).</Text>,
  },
  {
    label: "Carregar a pasta",
    body: (
      <Text size="sm">
        Clique em "Carregar sem compactação" e escolha a pasta <Code>~/radar-vagas-extensao</Code>.
      </Text>
    ),
  },
  {
    label: "Fixar o ícone",
    body: (
      <Text size="sm">
        Fixe o ícone do Radar na barra (ícone de quebra-cabeça, depois alfinete).
      </Text>
    ),
  },
  {
    label: "Conectar",
    body: <Text size="sm">Clique no ícone, cole o token e clique em Conectar.</Text>,
  },
];

export function ExtensionPage() {
  const status = useExtensionStatus();
  const token = useExtensionToken();
  const connected = status.data?.connected ?? false;

  return (
    <>
      <PageHeader
        title="Extensão"
        subtitle="Conecte o navegador para o agente trabalhar nas abas"
      />
      <Stack gap="lg" maw={760}>
        <Paper withBorder p="lg" radius="md">
          {status.isPending ? (
            <LoadingState />
          ) : status.isError ? (
            <ErrorState error={status.error} onRetry={() => void status.refetch()} />
          ) : (
            <Group gap="md">
              {connected ? (
                <IconPlugConnected size={36} color="var(--mantine-color-green-7)" />
              ) : (
                <IconPlugConnectedX size={36} color="var(--mantine-color-orange-7)" />
              )}
              <Badge size="xl" color={connected ? "green" : "orange"} variant="light" tt="none">
                {connected ? "Conectada" : "Aguardando conexão"}
              </Badge>
            </Group>
          )}
        </Paper>

        {token.isError ? (
          <ErrorState error={token.error} onRetry={() => void token.refetch()} />
        ) : (
          <TokenBox token={token.data?.token ?? null} />
        )}

        <Paper withBorder p="lg" radius="md">
          <Title order={4} mb="md">
            Instalação
          </Title>
          <Stepper
            active={connected ? STEPS.length : 0}
            orientation="vertical"
            size="sm"
            allowNextStepsSelect={false}
          >
            {STEPS.map((s) => (
              <Stepper.Step key={s.label} label={s.label} description={s.body} />
            ))}
          </Stepper>
        </Paper>

        <Paper withBorder p="lg" radius="md">
          <Title order={4} mb="xs">
            Como testar
          </Title>
          <List type="ordered" spacing="xs" size="sm">
            <List.Item>Abra a página de uma vaga da Gupy numa aba.</List.Item>
            <List.Item>Vá para a página Agente.</List.Item>
            <List.Item>
              Peça: <Code>Leia a vaga da aba atual e salve como interesse</Code>
            </List.Item>
          </List>
        </Paper>
      </Stack>
    </>
  );
}
