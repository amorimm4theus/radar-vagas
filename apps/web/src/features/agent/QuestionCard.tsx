import { Button, Checkbox, Group, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { IconHandStop } from "@tabler/icons-react";
import { useState } from "react";
import type { AgentAnswer } from "../../api/types";

interface Props {
  question: { id: number; text: string };
  loading?: boolean;
  onAnswer: (a: AgentAnswer) => void;
}

export function QuestionCard({ question, loading, onAnswer }: Props) {
  const [answer, setAnswer] = useState("");
  const [remember, setRemember] = useState(false);

  const submit = () => {
    const text = answer.trim();
    if (!text) return;
    onAnswer({ id: question.id, answer: text, remember });
    setAnswer("");
  };

  return (
    <Paper
      withBorder
      p="lg"
      radius="md"
      bg="yellow.0"
      style={{ borderColor: "var(--mantine-color-yellow-5)" }}
    >
      <Stack gap="sm">
        <Group gap="xs">
          <IconHandStop size={20} color="var(--mantine-color-yellow-8)" />
          <Title order={4}>O agente precisa de você</Title>
        </Group>
        <Text>{question.text}</Text>
        <TextInput
          aria-label="Sua resposta"
          placeholder="Digite a resposta e tecle Enter"
          value={answer}
          onChange={(e) => setAnswer(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Checkbox
          label="Lembrar esta resposta"
          checked={remember}
          onChange={(e) => setRemember(e.currentTarget.checked)}
        />
        <Group>
          <Button
            color="yellow"
            c="black"
            onClick={submit}
            loading={loading}
            disabled={!answer.trim()}
          >
            Responder
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
