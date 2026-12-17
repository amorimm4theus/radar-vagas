// Lista dos motivos que compõem a nota da vaga.
import { Group, List, Text } from "@mantine/core";
import type { ScoreReason } from "@radar/contracts";

const MARK: Record<ScoreReason["kind"], { color: string; symbol: string; name: string }> = {
  plus: { color: "#0a7d4f", symbol: "+", name: "positivo" },
  minus: { color: "#b42318", symbol: "−", name: "negativo" },
  info: { color: "#5b6475", symbol: "i", name: "informativo" },
};

export function ScoreReasonsList({ reasons }: { reasons: ScoreReason[] }) {
  return (
    <section aria-label="Por que essa nota">
      <Text fw={650} size="sm" mb={6}>
        Por que essa nota
      </Text>
      {reasons.length === 0 ? (
        <Text size="sm" c="dimmed">
          Sem detalhes para esta vaga. Salve o perfil de novo para recalcular.
        </Text>
      ) : (
        <List listStyleType="none" spacing={4} p={0}>
          {reasons.map((r) => {
            const m = MARK[r.kind];
            return (
              <List.Item key={r.label} data-kind={r.kind}>
                <Group gap={8} wrap="nowrap" align="flex-start">
                  <span
                    role="img"
                    aria-label={m.name}
                    style={{
                      color: m.color,
                      fontWeight: 700,
                      width: 14,
                      textAlign: "center",
                      flex: "none",
                    }}
                  >
                    {m.symbol}
                  </span>
                  <Text size="sm">{r.label}</Text>
                </Group>
              </List.Item>
            );
          })}
        </List>
      )}
    </section>
  );
}
