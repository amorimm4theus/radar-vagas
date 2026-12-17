// Selo com o status da candidatura.
import { Badge } from "@mantine/core";
import type { ApplicationStatus } from "@radar/contracts";
import { STATUS_COLOR, STATUS_LABEL } from "../lib/labels";

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <Badge variant="light" color={STATUS_COLOR[status]} radius="sm" style={{ overflow: "visible" }}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}
