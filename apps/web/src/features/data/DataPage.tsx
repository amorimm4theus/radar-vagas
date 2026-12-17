// Página Dados: baixar backup e restaurar com conferência prévia dos números.
import { Alert, Button, Checkbox, Modal, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDatabaseExport } from "@tabler/icons-react";
import { useState } from "react";
import { BACKUP_URL, type RestoreCounts, restoreBackup } from "../../api/client";
import { PageHeader } from "../../components/PageHeader";
import { Section } from "../../components/Section";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function DataPage() {
  const [backup, setBackup] = useState<unknown>(null);
  const [counts, setCounts] = useState<RestoreCounts | null>(null);
  const [withProfile, setWithProfile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (file: File | null) => {
    setError(null);
    if (!file) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setError("O arquivo escolhido não é um JSON válido.");
      return;
    }
    setBusy(true);
    try {
      setCounts(await restoreBackup(parsed, { dryRun: true }));
      setBackup(parsed);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao ler o backup.");
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setCounts(null);
    setBackup(null);
    setWithProfile(false);
  };

  const apply = async () => {
    setBusy(true);
    try {
      await restoreBackup(backup, { profile: withProfile });
      notifications.show({ color: "teal", message: "Backup restaurado." });
      close();
    } catch (e) {
      notifications.show({
        color: "red",
        title: "Falha ao restaurar",
        message: e instanceof Error ? e.message : "Erro desconhecido",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Dados"
        subtitle="Tudo fica no seu computador. Nada é enviado para servidores do Radar."
      />
      <Stack gap="lg" maw={640}>
        <Section title="Baixar backup">
          <Text size="sm">
            Um arquivo JSON com vagas, status, anotações, perfil, notas por site e histórico do
            agente. Não inclui logs, tokens nem chaves.
          </Text>
          <Button
            component="a"
            href={BACKUP_URL}
            download
            leftSection={<IconDatabaseExport size={16} />}
            w="fit-content"
          >
            Baixar backup
          </Button>
        </Section>
        <Section title="Restaurar">
          <Text size="sm">
            Mescla o backup com o que já existe: vagas novas entram, o status mais avançado vence e
            as notas repetidas são ignoradas. Você confere os números antes de aplicar.
          </Text>
          <input
            type="file"
            aria-label="Restaurar"
            accept="application/json,.json"
            disabled={busy}
            onChange={(e) => {
              const input = e.currentTarget;
              void pick(input.files?.[0] ?? null).finally(() => {
                input.value = "";
              });
            }}
          />
          {error && (
            <Alert color="red" variant="light">
              {error}
            </Alert>
          )}
        </Section>
      </Stack>
      <Modal opened={counts !== null} onClose={close} title="Confirmar restauração" centered>
        {counts && (
          <Stack gap="xs">
            <Text size="sm">Ao aplicar, serão feitas estas mudanças:</Text>
            <Text size="sm">
              {plural(counts.jobs.added, "vaga nova", "vagas novas")},{" "}
              {plural(counts.jobs.updated, "vaga atualizada", "vagas atualizadas")},{" "}
              {counts.jobs.unchanged} sem mudança.
            </Text>
            <Text size="sm">
              {plural(counts.siteNotes.added, "nota de site nova", "notas de site novas")} (
              {counts.siteNotes.skipped} repetidas).
            </Text>
            <Text size="sm">
              {plural(counts.agentRuns.added, "tarefa do agente", "tarefas do agente")} (
              {counts.agentRuns.skipped} já existentes).
            </Text>
            <Checkbox
              mt="xs"
              checked={withProfile}
              onChange={(e) => setWithProfile(e.currentTarget.checked)}
              label="Substituir também o meu perfil pelo do backup"
            />
            <Button mt="sm" onClick={apply} loading={busy}>
              Aplicar restauração
            </Button>
            <Button variant="default" onClick={close} disabled={busy}>
              Cancelar
            </Button>
          </Stack>
        )}
      </Modal>
    </>
  );
}
