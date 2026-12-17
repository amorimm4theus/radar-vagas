// Ficha do candidato: pretensões, idiomas e respostas fixas que o agente usa nos formulários.
import { Grid, NumberInput, Select, Switch, Text, Textarea, TextInput } from "@mantine/core";
import { type Candidate, DEFAULT_SALARY_RULE, LanguageLevel } from "@radar/contracts";
import { Section } from "../../components/Section";

const LEVELS = LanguageLevel.options;

const SALARY_FIELDS = [
  ["cltRemote", "CLT remoto"],
  ["pj", "PJ"],
  ["hybrid", "Híbrido"],
  ["onsiteCapital", "Presencial em capital"],
  ["outsideSpecialty", "Fora da especialidade"],
] as const;

/** CPF, RG e senhas nunca ficam aqui: o agente sempre pergunta a você. */
export function CandidateSection({
  value,
  onChange,
}: {
  value: Candidate;
  onChange: (c: Candidate) => void;
}) {
  const set = <K extends keyof Candidate>(key: K, v: Candidate[K]) =>
    onChange({ ...value, [key]: v });
  const setSalary = (key: (typeof SALARY_FIELDS)[number][0], v: number | undefined) =>
    onChange({ ...value, salary: { ...value.salary, [key]: v } });
  return (
    <Section title="Ficha do candidato">
      <Text size="sm" c="dimmed">
        O agente usa estas respostas nos formulários sem perguntar. CPF, RG e senhas ficam fora:
        você sempre digita.
      </Text>
      <Grid>
        {SALARY_FIELDS.map(([key, label]) => (
          <Grid.Col key={key} span={{ base: 12, sm: 4 }}>
            <NumberInput
              label={`Pretensão: ${label}`}
              min={0}
              step={500}
              thousandSeparator="."
              decimalSeparator=","
              prefix="R$ "
              value={value.salary?.[key] ?? ""}
              onChange={(v) => setSalary(key, typeof v === "number" ? v : undefined)}
            />
          </Grid.Col>
        ))}
      </Grid>
      <TextInput
        label="Regra salarial"
        value={value.salaryRule ?? DEFAULT_SALARY_RULE}
        onChange={(e) => set("salaryRule", e.currentTarget.value)}
      />
      <Grid>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Select
            label="Inglês"
            data={LEVELS}
            value={value.englishLevel ?? null}
            onChange={(v) => set("englishLevel", (v as Candidate["englishLevel"]) ?? undefined)}
            clearable
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Select
            label="Espanhol"
            data={LEVELS}
            value={value.spanishLevel ?? null}
            onChange={(v) => set("spanishLevel", (v as Candidate["spanishLevel"]) ?? undefined)}
            clearable
          />
        </Grid.Col>
      </Grid>
      <Switch
        label="Aceito mudar de cidade"
        checked={value.relocation ?? false}
        onChange={(e) => set("relocation", e.currentTarget.checked)}
      />
      <Switch
        label="Possuo CNPJ"
        checked={value.hasCompany ?? false}
        onChange={(e) => set("hasCompany", e.currentTarget.checked)}
      />
      <Textarea
        label="Resumo profissional"
        description="Até 1200 caracteres"
        maxLength={1200}
        autosize
        minRows={3}
        value={value.summary ?? ""}
        onChange={(e) => set("summary", e.currentTarget.value)}
      />
    </Section>
  );
}
