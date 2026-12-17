// Notas que o agente guardou por site.
import { ActionIcon, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { useDeleteSiteNote, useSiteNotes } from "../../hooks/useAgent";
import { groupByDomain } from "./runs";

export function SiteNotes() {
  const notes = useSiteNotes();
  const del = useDeleteSiteNote();
  const groups = groupByDomain(notes.data ?? []);

  return (
    <Paper withBorder radius="md" p="lg">
      <Title order={4} mb="sm">
        O que o agente aprendeu
      </Title>
      {groups.length === 0 ? (
        <Text size="sm" c="dimmed">
          Nada aprendido ainda.
        </Text>
      ) : (
        <Stack gap="md">
          {groups.map((g) => (
            <Stack key={g.domain} gap={4}>
              <Text fw={600} ff="monospace" size="sm">
                {g.domain}
              </Text>
              {g.notes.map((n) => (
                <Group key={n.id} gap="xs" wrap="nowrap" align="flex-start" justify="space-between">
                  <Text size="sm">{n.note}</Text>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    aria-label={`Apagar anotação de ${g.domain}`}
                    onClick={() => del.mutate(n.id)}
                  >
                    <IconTrash size={16} />
                  </ActionIcon>
                </Group>
              ))}
            </Stack>
          ))}
        </Stack>
      )}
    </Paper>
  );
}
