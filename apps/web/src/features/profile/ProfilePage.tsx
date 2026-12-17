// Página Perfil: preferências que guiam a pontuação das vagas e a ficha usada pelo agente.
import {
  Button,
  Checkbox,
  Grid,
  Group,
  NumberInput,
  Stack,
  Switch,
  TagsInput,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { DEFAULT_SALARY_RULE, type Profile, type WorkMode } from "@radar/contracts";
import { IconDeviceFloppy } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { ErrorState, LoadingState } from "../../components/QueryState";
import { Section } from "../../components/Section";
import { useProfile, useSaveProfile } from "../../hooks/useProfile";
import { MODE_LABEL } from "../../lib/labels";
import { AutoSubmitSection } from "./AutoSubmitSection";
import { CandidateSection } from "./CandidateSection";
import { RememberedAnswers } from "./RememberedAnswers";

const PROFILE_MODES: WorkMode[] = ["remoto", "hibrido", "presencial"];

type SectionProps = {
  form: Profile;
  set: <K extends keyof Profile>(key: K, value: Profile[K]) => void;
};

function BasicsSection({ form, set }: SectionProps) {
  return (
    <Section title="Dados básicos">
      <Grid>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <TextInput
            label="Nome"
            value={form.name}
            onChange={(e) => set("name", e.currentTarget.value)}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <TextInput
            label="Cidade onde mora"
            value={form.homeCity}
            onChange={(e) => set("homeCity", e.currentTarget.value)}
          />
        </Grid.Col>
      </Grid>
      <TagsInput
        label="Cidades próximas"
        description="Vagas presenciais ou híbridas nessas cidades pontuam melhor"
        value={form.nearbyCities}
        onChange={(v) => set("nearbyCities", v)}
      />
      <Switch
        label="Aceito mudar de cidade"
        checked={form.acceptsRelocation}
        onChange={(e) => set("acceptsRelocation", e.currentTarget.checked)}
      />
      <TagsInput
        label="Cidades preferidas"
        value={form.preferredCities}
        onChange={(v) => set("preferredCities", v)}
      />
    </Section>
  );
}

function PreferencesSection({ form, set }: SectionProps) {
  return (
    <Section title="Preferências de vaga">
      <TagsInput label="Habilidades" value={form.skills} onChange={(v) => set("skills", v)} />
      <TagsInput
        label="Habilidades a evitar"
        value={form.avoidSkills}
        onChange={(v) => set("avoidSkills", v)}
      />
      <TagsInput
        label="Palavras-chave"
        value={form.keywords}
        onChange={(v) => set("keywords", v)}
      />
      <Checkbox.Group
        label="Modos aceitos"
        value={form.modes}
        onChange={(v) => set("modes", v as WorkMode[])}
      >
        <Group mt={6}>
          {PROFILE_MODES.map((m) => (
            <Checkbox key={m} value={m} label={MODE_LABEL[m]} />
          ))}
        </Group>
      </Checkbox.Group>
      <NumberInput
        label="Pretensão mínima (R$)"
        min={0}
        step={500}
        thousandSeparator="."
        decimalSeparator=","
        prefix="R$ "
        value={form.minSalary}
        onChange={(v) => set("minSalary", typeof v === "number" ? v : 0)}
        maw={260}
      />
    </Section>
  );
}

function ProfileForm({ initial }: { initial: Profile }) {
  const save = useSaveProfile();
  const [form, setForm] = useState<Profile>(initial);
  useEffect(() => setForm(initial), [initial]);
  const set: SectionProps["set"] = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate(form, {
      onSuccess: () => notifications.show({ color: "teal", message: "Perfil salvo." }),
      onError: (err) =>
        notifications.show({ color: "red", title: "Falha ao salvar", message: err.message }),
    });
  };

  return (
    <form onSubmit={submit}>
      <Stack gap="lg" maw={860}>
        <BasicsSection form={form} set={set} />
        <PreferencesSection form={form} set={set} />
        <CandidateSection
          value={form.candidate ?? { salaryRule: DEFAULT_SALARY_RULE }}
          onChange={(c) => set("candidate", c)}
        />
        <AutoSubmitSection value={form.autoSubmit} onChange={(v) => set("autoSubmit", v)} />
        <RememberedAnswers />
        <Group>
          <Button
            type="submit"
            leftSection={<IconDeviceFloppy size={16} />}
            loading={save.isPending}
          >
            Salvar perfil
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export function ProfilePage() {
  const profile = useProfile();
  return (
    <>
      <PageHeader
        title="Perfil"
        subtitle="Suas preferências guiam a pontuação e os filtros das vagas"
      />
      {profile.isPending ? (
        <LoadingState />
      ) : profile.isError ? (
        <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
      ) : (
        <ProfileForm initial={profile.data} />
      )}
    </>
  );
}
