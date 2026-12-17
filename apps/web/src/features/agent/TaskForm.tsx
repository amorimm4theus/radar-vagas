// Formulário para iniciar uma tarefa do agente.
import { Button, Chip, Group, Paper, Stack, Textarea, Title } from "@mantine/core";
import { IconPlayerPlay } from "@tabler/icons-react";
import { useState } from "react";

export const EXAMPLES = [
  "Abra a vaga que está na aba atual, leia os requisitos e salve como interesse se combinar com meu perfil",
  "Preencha o formulário da vaga aberta com meus dados e pare antes de enviar",
  "Liste minhas vagas com nota acima de 70 em Curitiba",
];

interface Props {
  configured: boolean;
  starting?: boolean;
  onStart: (task: string) => void;
}

export function TaskForm({ configured, starting, onStart }: Props) {
  const [task, setTask] = useState("");
  const canStart = configured && task.trim().length > 0;

  return (
    <Paper withBorder p="lg" radius="md">
      <Stack gap="md">
        <Title order={4}>Tarefa</Title>
        <Textarea
          label="O que o agente deve fazer?"
          placeholder="Descreva a tarefa em linguagem natural"
          autosize
          minRows={3}
          value={task}
          onChange={(e) => setTask(e.currentTarget.value)}
        />
        <Group gap="xs" aria-label="Exemplos">
          {EXAMPLES.map((ex) => (
            <Chip
              key={ex}
              checked={false}
              variant="outline"
              size="xs"
              onChange={() => setTask(ex)}
              styles={{
                label: {
                  height: "auto",
                  whiteSpace: "normal",
                  textAlign: "left",
                  padding: "4px 12px",
                },
              }}
            >
              {ex}
            </Chip>
          ))}
        </Group>
        <Group>
          <Button
            leftSection={<IconPlayerPlay size={16} />}
            disabled={!canStart}
            loading={starting}
            onClick={() => {
              onStart(task.trim());
              setTask("");
            }}
          >
            Iniciar agente
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
