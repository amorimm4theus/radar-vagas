// Seção de envio automático do perfil: modo, nota mínima, limite diário e sites liberados.
import { Alert, NumberInput, SegmentedControl, Slider, Stack, Switch, Text } from "@mantine/core";
import type { AutoSubmit } from "@radar/contracts";
import { IconAlertTriangle } from "@tabler/icons-react";
import { Section } from "../../components/Section";
import { useAutoSubmit } from "../../hooks/useProfile";

/**
 * Desligado por padrão. Modo por site: o servidor confere o mínimo de candidaturas revisadas ao salvar.
 * Modo volume: envia sozinho as vagas compatíveis (nota mínima), dentro do limite diário.
 */
export function AutoSubmitSection({
  value,
  onChange,
}: {
  value: AutoSubmit;
  onChange: (v: AutoSubmit) => void;
}) {
  const status = useAutoSubmit();
  const required = value.requireReviewedCount;
  const toggle = (domain: string, on: boolean) =>
    onChange({
      ...value,
      domains: on
        ? [...new Set([...value.domains, domain])]
        : value.domains.filter((d) => d !== domain),
    });
  return (
    <Section title="Envio automático (avançado)">
      <SegmentedControl
        fullWidth
        value={value.mode}
        onChange={(m) => onChange({ ...value, mode: m as AutoSubmit["mode"] })}
        data={[
          { value: "off", label: "Desligado" },
          { value: "por-site", label: "Por site" },
          { value: "volume", label: "Volume" },
        ]}
      />
      {value.mode !== "off" && (
        <Alert color="yellow" icon={<IconAlertTriangle size={18} />}>
          O envio de uma candidatura não tem volta. Com isto ligado, o agente clica no botão final
          sozinho, sem você revisar antes. LinkedIn, Indeed e Catho nunca são liberados, e em
          CAPTCHA ou bloqueio o agente para e chama você.
          {value.mode === "por-site" &&
            ` Só liga em um site depois de ${required} candidaturas suas, revisadas por você ali.`}
        </Alert>
      )}
      {value.mode === "volume" && (
        <Stack gap="xs">
          <Text size="sm" fw={500}>
            Nota mínima da vaga: {value.minScore}
          </Text>
          <Text size="xs" c="dimmed">
            Só vagas novas ou com interesse, nos ATS conhecidos, sem aviso de candidatura parecida e
            com nota igual ou acima desta.
          </Text>
          <Slider
            aria-label="Nota mínima"
            min={0}
            max={100}
            value={value.minScore}
            onChange={(v) => onChange({ ...value, minScore: v })}
          />
        </Stack>
      )}
      {value.mode === "por-site" &&
        (status.data?.domains ?? []).map((d) => {
          const on = value.domains.includes(d.domain);
          const reviewed = d.reviewed;
          return (
            <Switch
              key={d.domain}
              label={d.domain}
              description={`você revisou ${reviewed} de ${required} candidaturas neste site`}
              checked={on}
              disabled={!on && reviewed < required}
              onChange={(e) => toggle(d.domain, e.currentTarget.checked)}
            />
          );
        })}
      {status.isError && (
        <Text size="sm" c="dimmed">
          Não consegui carregar os sites elegíveis.
        </Text>
      )}
      {value.mode !== "off" && (
        <NumberInput
          label="Limite diário de envios automáticos"
          description={
            status.data ? `Hoje: ${status.data.usedToday} de ${value.dailyLimit}` : undefined
          }
          min={1}
          max={100}
          value={value.dailyLimit}
          onChange={(v) => onChange({ ...value, dailyLimit: typeof v === "number" ? v : 30 })}
          maw={260}
        />
      )}
    </Section>
  );
}
