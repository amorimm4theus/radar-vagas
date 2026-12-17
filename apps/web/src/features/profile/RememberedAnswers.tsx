// Respostas que o agente lembrou: lista com edição inline e exclusão.
import { ActionIcon, Group, Stack, Text, TextInput } from "@mantine/core";
import { IconCheck, IconPencil, IconTrash, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { Section } from "../../components/Section";
import { useAnswers, useDeleteAnswer, useSaveAnswer } from "../../hooks/useProfile";

function AnswerRow({ a }: { a: { id: number; question: string; answer: string } }) {
  const save = useSaveAnswer();
  const del = useDeleteAnswer();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(a.answer);
  return (
    <Group gap="xs" wrap="nowrap" align="flex-start" justify="space-between">
      <Stack gap={2} style={{ flex: 1 }}>
        <Text size="sm" fw={600}>
          {a.question}
        </Text>
        {editing ? (
          <TextInput
            aria-label={`Resposta para ${a.question}`}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
          />
        ) : (
          <Text size="sm" c={a.answer ? undefined : "dimmed"}>
            {a.answer || "(sem resposta)"}
          </Text>
        )}
      </Stack>
      {editing ? (
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="subtle"
            aria-label="Salvar resposta"
            onClick={() =>
              save.mutate(
                { question: a.question, answer: text },
                { onSuccess: () => setEditing(false) },
              )
            }
          >
            <IconCheck size={16} />
          </ActionIcon>
          <ActionIcon variant="subtle" aria-label="Cancelar" onClick={() => setEditing(false)}>
            <IconX size={16} />
          </ActionIcon>
        </Group>
      ) : (
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="subtle"
            aria-label="Editar resposta"
            onClick={() => setEditing(true)}
          >
            <IconPencil size={16} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="red"
            aria-label="Apagar resposta"
            onClick={() => del.mutate(a.id)}
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      )}
    </Group>
  );
}

export function RememberedAnswers() {
  const answers = useAnswers();
  return (
    <Section title="Respostas lembradas">
      {(answers.data ?? []).length === 0 ? (
        <Text size="sm" c="dimmed">
          Nada lembrado ainda. Marque "lembrar" ao responder o agente.
        </Text>
      ) : (
        (answers.data ?? []).map((a) => <AnswerRow key={a.id} a={a} />)
      )}
    </Section>
  );
}
