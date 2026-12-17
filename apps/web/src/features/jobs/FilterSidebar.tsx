// Barra lateral de filtros da lista de vagas (busca, status, modo, tecnologias, salário, ordem).
import {
  Button,
  Checkbox,
  Group,
  MultiSelect,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { useDebouncedCallback } from "@mantine/hooks";
import type { WorkMode } from "@radar/contracts";
import type { JobFilter } from "@radar/core";
import { IconSearch, IconX } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import type { Facets } from "../../api/types";
import { ALL_STATUSES, FILTERABLE_MODES, MODE_LABEL, STATUS_LABEL } from "../../lib/labels";

type SalaryMode = "todas" | "com" | "sem";

const salaryMode = (f: JobFilter): SalaryMode =>
  f.withSalary === true ? "com" : f.withSalary === false ? "sem" : "todas";

const SORTS = [
  { value: "score", label: "Maior pontuação" },
  { value: "date", label: "Mais recentes" },
  { value: "salary", label: "Maior salário" },
  { value: "company", label: "Empresa (A–Z)" },
];

interface Props {
  filter: JobFilter;
  facets: Facets | undefined;
  onChange: (patch: Partial<JobFilter>) => void;
  onReset: () => void;
}

/** Filtro de salário: com/sem faixa e mínimo (com debounce). */
function SalaryFilter({ filter, onChange }: Pick<Props, "filter" | "onChange">) {
  const [minSalary, setMinSalary] = useState<number | string>(filter.minSalary ?? "");
  useEffect(() => setMinSalary(filter.minSalary ?? ""), [filter.minSalary]);
  const pushSalary = useDebouncedCallback(
    (v: number | string) => onChange({ minSalary: typeof v === "number" && v > 0 ? v : undefined }),
    500,
  );

  return (
    <Stack gap={6}>
      <Text size="sm" fw={500}>
        Salário
      </Text>
      <SegmentedControl
        fullWidth
        size="xs"
        value={salaryMode(filter)}
        onChange={(v) =>
          onChange({
            withSalary: v === "com" ? true : v === "sem" ? false : undefined,
            minSalary: v === "sem" ? undefined : filter.minSalary,
          })
        }
        data={[
          { value: "todas", label: "Todas" },
          { value: "com", label: "Com salário" },
          { value: "sem", label: "Sem salário" },
        ]}
      />
      <NumberInput
        placeholder="Salário mínimo (R$)"
        aria-label="Salário mínimo"
        min={0}
        step={500}
        thousandSeparator="."
        decimalSeparator=","
        prefix="R$ "
        hideControls
        disabled={filter.withSalary === false}
        value={minSalary}
        onChange={(v) => {
          setMinSalary(v);
          pushSalary(v);
        }}
      />
    </Stack>
  );
}

export function FilterSidebar({ filter, facets, onChange, onReset }: Props) {
  const [text, setText] = useState(filter.text ?? "");

  // Mantém os campos locais em sincronia quando a URL muda (ex.: limpar filtros).
  useEffect(() => setText(filter.text ?? ""), [filter.text]);

  const pushText = useDebouncedCallback((v: string) => onChange({ text: v || undefined }), 400);
  const toggleMode = (mode: WorkMode, on: boolean) => {
    const cur = filter.modes ?? [];
    const next = on ? [...cur, mode] : cur.filter((m) => m !== mode);
    onChange({ modes: next.length ? next : undefined });
  };

  return (
    <Paper withBorder p="md" radius="md" component="aside" aria-label="Filtros">
      <Stack gap="md">
        <Group justify="space-between">
          <Text fw={650}>Filtros</Text>
          <Button
            variant="subtle"
            size="compact-xs"
            color="gray"
            leftSection={<IconX size={12} />}
            onClick={onReset}
          >
            Limpar
          </Button>
        </Group>

        <TextInput
          label="Busca"
          placeholder="Título ou empresa"
          leftSection={<IconSearch size={16} />}
          value={text}
          onChange={(e) => {
            setText(e.currentTarget.value);
            pushText(e.currentTarget.value);
          }}
        />

        <MultiSelect
          label="Status"
          placeholder={filter.status?.length ? undefined : "Todos"}
          data={ALL_STATUSES.map((s) => ({
            value: s,
            label: `${STATUS_LABEL[s]}${facets?.counts[s] !== undefined ? ` (${facets.counts[s]})` : ""}`,
          }))}
          value={filter.status ?? []}
          onChange={(v) => onChange({ status: v.length ? (v as JobFilter["status"]) : undefined })}
          clearable
        />

        <Stack gap={6} role="group" aria-label="Modo de trabalho">
          <Text size="sm" fw={500}>
            Modo de trabalho
          </Text>
          {FILTERABLE_MODES.map((m) => (
            <Checkbox
              key={m}
              label={MODE_LABEL[m]}
              checked={filter.modes?.includes(m) ?? false}
              onChange={(e) => toggleMode(m, e.currentTarget.checked)}
            />
          ))}
        </Stack>

        <Stack gap={8}>
          <Switch
            label="🚚 Exige mudança"
            checked={filter.relocation ?? false}
            onChange={(e) => onChange({ relocation: e.currentTarget.checked || undefined })}
          />
          <Switch
            label="🏖️ Cidade de praia"
            checked={filter.beachCity ?? false}
            onChange={(e) => onChange({ beachCity: e.currentTarget.checked || undefined })}
          />
        </Stack>

        <Select
          label="Estado (UF)"
          placeholder="Todos"
          data={facets?.ufs ?? []}
          value={filter.uf ?? null}
          onChange={(v) => onChange({ uf: v ?? undefined })}
          clearable
          searchable
        />

        <MultiSelect
          label="Tecnologias (todas)"
          placeholder={filter.techs?.length ? undefined : "Ex.: php, react"}
          data={facets?.techs ?? []}
          value={filter.techs ?? []}
          onChange={(v) => onChange({ techs: v.length ? v : undefined })}
          searchable
          clearable
        />

        <Select
          label="Fonte"
          placeholder="Todas"
          data={facets?.sources ?? []}
          value={filter.source ?? null}
          onChange={(v) => onChange({ source: v ?? undefined })}
          clearable
        />

        <SalaryFilter filter={filter} onChange={onChange} />

        <Select
          label="Ordenar por"
          data={SORTS}
          value={filter.sort ?? "score"}
          onChange={(v) => onChange({ sort: (v as JobFilter["sort"]) ?? undefined })}
          allowDeselect={false}
        />
      </Stack>
    </Paper>
  );
}
