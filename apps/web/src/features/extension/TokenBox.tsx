// Caixa do token de conexão da extensão, com mostrar/ocultar e copiar.
import { ActionIcon, Button, CopyButton, Group, Text, Tooltip } from "@mantine/core";
import { IconCheck, IconCopy, IconEye, IconEyeOff } from "@tabler/icons-react";
import { useState } from "react";
import { Section } from "../../components/Section";

export const maskToken = (t: string) => "•".repeat(Math.min(Math.max(t.length, 8), 32));

export function TokenBox({ token }: { token: string | null }) {
  const [visible, setVisible] = useState(false);
  return (
    <Section title="Token de conexão">
      {token === null ? (
        <Text size="sm" c="dimmed">
          Token indisponível.
        </Text>
      ) : (
        <Group gap="xs" wrap="nowrap">
          <Text
            ff="monospace"
            data-testid="token"
            style={{
              flex: 1,
              wordBreak: "break-all",
              background: "var(--mantine-color-gray-0)",
              padding: "8px 12px",
              borderRadius: 8,
            }}
          >
            {visible ? token : maskToken(token)}
          </Text>
          <Tooltip label={visible ? "Ocultar" : "Mostrar"}>
            <ActionIcon
              variant="default"
              size="lg"
              aria-label={visible ? "Ocultar token" : "Mostrar token"}
              onClick={() => setVisible((v) => !v)}
            >
              {visible ? <IconEyeOff size={18} /> : <IconEye size={18} />}
            </ActionIcon>
          </Tooltip>
          <CopyButton value={token}>
            {({ copied, copy }) => (
              <Button
                variant="light"
                onClick={copy}
                leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              >
                {copied ? "Copiado" : "Copiar token"}
              </Button>
            )}
          </CopyButton>
        </Group>
      )}
    </Section>
  );
}
