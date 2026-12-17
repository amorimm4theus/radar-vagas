// Selo colorido com a nota da vaga.
import { Badge } from "@mantine/core";
import { scoreColor } from "../lib/labels";

export function ScoreBadge({ score }: { score: number }) {
  return (
    <Badge
      color={scoreColor(score)}
      variant="filled"
      radius="sm"
      miw={42}
      aria-label={`Pontuação ${Math.round(score)}`}
    >
      {Math.round(score)}
    </Badge>
  );
}
