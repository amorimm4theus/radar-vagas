// Tabela de vagas com ordenação e seleção.
import { Badge, Group, Table, Text, Tooltip } from "@mantine/core";
import type { Job } from "@radar/contracts";
import { IconBeach, IconTruckDelivery } from "@tabler/icons-react";
import { ScoreBadge } from "../../components/ScoreBadge";
import { StatusBadge } from "../../components/StatusBadge";
import { formatLocation, formatSalary, MODE_LABEL } from "../../lib/labels";
import { topReasons } from "../../lib/scoreReasons";

const MAX_TECHS = 4;

interface Props {
  jobs: Job[];
  selectedId?: string | null;
  onSelect: (job: Job) => void;
}

export function JobsTable({ jobs, selectedId, onSelect }: Props) {
  return (
    <Table.ScrollContainer minWidth={820}>
      <Table highlightOnHover verticalSpacing="sm" horizontalSpacing="md" aria-label="Vagas">
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={64}>Score</Table.Th>
            <Table.Th>Vaga</Table.Th>
            <Table.Th>Modo / local</Table.Th>
            <Table.Th>Salário</Table.Th>
            <Table.Th>Tecnologias</Table.Th>
            <Table.Th>Status</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {jobs.map((job) => {
            const salary = formatSalary(job.salary);
            return (
              <Table.Tr
                key={job.id}
                onClick={() => onSelect(job)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(job);
                  }
                }}
                tabIndex={0}
                bg={job.id === selectedId ? "var(--mantine-color-brand-0)" : undefined}
                style={{ cursor: "pointer" }}
              >
                <Table.Td>
                  <Tooltip
                    multiline
                    w={280}
                    disabled={job.scoreReasons.length === 0}
                    label={topReasons(job.scoreReasons, 3).map((r) => (
                      <div key={r.label}>{r.label}</div>
                    ))}
                  >
                    <span style={{ display: "inline-block" }}>
                      <ScoreBadge score={job.score} />
                    </span>
                  </Tooltip>
                </Table.Td>
                <Table.Td maw={340}>
                  <Text fw={600} size="sm" lineClamp={2}>
                    {job.title}
                  </Text>
                  <Text size="xs" c="#4a5260">
                    {job.company}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Group gap={6} wrap="nowrap">
                    <Text size="sm">{MODE_LABEL[job.mode]}</Text>
                    {job.relocation && (
                      <Tooltip label="Exige mudança">
                        <IconTruckDelivery size={16} aria-label="Exige mudança" />
                      </Tooltip>
                    )}
                    {job.beachCity && (
                      <Tooltip label="Cidade de praia">
                        <IconBeach size={16} aria-label="Cidade de praia" />
                      </Tooltip>
                    )}
                  </Group>
                  <Text size="xs" c="#4a5260">
                    {formatLocation(job)}
                  </Text>
                </Table.Td>
                <Table.Td style={{ whiteSpace: "nowrap" }}>
                  {salary ? (
                    <Text size="sm" fw={500} c="#00594e">
                      {salary}
                    </Text>
                  ) : (
                    <Text size="sm" c="dimmed">
                      —
                    </Text>
                  )}
                </Table.Td>
                <Table.Td maw={260}>
                  <Group gap={4}>
                    {job.techs.slice(0, MAX_TECHS).map((t) => (
                      <Badge key={t} variant="outline" color="gray" size="sm" radius="sm" tt="none">
                        {t}
                      </Badge>
                    ))}
                    {job.techs.length > MAX_TECHS && (
                      <Text size="xs" c="dimmed">
                        +{job.techs.length - MAX_TECHS}
                      </Text>
                    )}
                  </Group>
                </Table.Td>
                <Table.Td style={{ whiteSpace: "nowrap" }}>
                  <StatusBadge status={job.status} />
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
