// Estados padrão de carregando, erro e vazio.
import { Alert, Center, Loader, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconInbox } from "@tabler/icons-react";
import type { ReactNode } from "react";

export function LoadingState({ label = "Carregando..." }: { label?: string }) {
  return (
    <Center py={64}>
      <Stack align="center" gap="xs">
        <Loader color="brand" />
        <Text c="dimmed" size="sm">
          {label}
        </Text>
      </Stack>
    </Center>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : "Erro inesperado.";
  return (
    <Alert
      color="red"
      variant="light"
      icon={<IconAlertTriangle size={18} />}
      title="Não foi possível carregar"
      role="alert"
    >
      <Text size="sm">{message}</Text>
      {onRetry && (
        <Text
          size="sm"
          mt={6}
          c="accent.6"
          component="button"
          type="button"
          onClick={onRetry}
          style={{ cursor: "pointer", background: "none", border: 0, padding: 0 }}
        >
          Tentar novamente
        </Text>
      )}
    </Alert>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Center py={64}>
      <Stack align="center" gap={6} maw={420} ta="center">
        <IconInbox size={36} color="var(--mantine-color-gray-5)" />
        <Text fw={600}>{title}</Text>
        {children && (
          <Text size="sm" c="dimmed">
            {children}
          </Text>
        )}
      </Stack>
    </Center>
  );
}
