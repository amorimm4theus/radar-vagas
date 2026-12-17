// Cartão padrão das páginas: borda, título opcional e conteúdo empilhado.
import { Paper, Stack, Title } from "@mantine/core";
import type { ReactNode } from "react";

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Paper withBorder p="lg" radius="md">
      <Stack gap="md">
        {title && <Title order={4}>{title}</Title>}
        {children}
      </Stack>
    </Paper>
  );
}
