// Casca do app: navegação lateral e rotas das páginas.
import { AppShell, Button, Group, NavLink, Text, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  IconBriefcase,
  IconDatabase,
  IconFileAnalytics,
  IconLayoutKanban,
  IconListSearch,
  IconPuzzle,
  IconRadar2,
  IconRobot,
  IconTerminal2,
  IconUser,
} from "@tabler/icons-react";
import { lazy, Suspense } from "react";
import { Navigate, Route, NavLink as RouterLink, Routes } from "react-router";
import { REPORT_URL } from "./api/client";
import { LoadingState } from "./components/QueryState";

const JobsPage = lazy(() =>
  import("./features/jobs/JobsPage").then((m) => ({ default: m.JobsPage })),
);
const ApplicationsPage = lazy(() =>
  import("./features/applications/ApplicationsPage").then((m) => ({ default: m.ApplicationsPage })),
);
const CollectPage = lazy(() =>
  import("./features/collect/CollectPage").then((m) => ({ default: m.CollectPage })),
);
const AgentPage = lazy(() =>
  import("./features/agent/AgentPage").then((m) => ({ default: m.AgentPage })),
);
const ExtensionPage = lazy(() =>
  import("./features/extension/ExtensionPage").then((m) => ({ default: m.ExtensionPage })),
);
const DataPage = lazy(() =>
  import("./features/data/DataPage").then((m) => ({ default: m.DataPage })),
);
const LogsPage = lazy(() =>
  import("./features/logs/LogsPage").then((m) => ({ default: m.LogsPage })),
);
const ProfilePage = lazy(() =>
  import("./features/profile/ProfilePage").then((m) => ({ default: m.ProfilePage })),
);

const NAV = [
  { to: "/vagas", label: "Vagas", icon: IconBriefcase },
  { to: "/candidaturas", label: "Candidaturas", icon: IconLayoutKanban },
  { to: "/coletar", label: "Coletar", icon: IconListSearch },
  { to: "/agente", label: "Agente", icon: IconRobot },
  { to: "/logs", label: "Logs", icon: IconTerminal2 },
  { to: "/perfil", label: "Perfil", icon: IconUser },
  { to: "/extensao", label: "Extensão", icon: IconPuzzle },
  { to: "/dados", label: "Dados", icon: IconDatabase },
];

export function App() {
  const [opened] = useDisclosure();
  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{ width: 232, breakpoint: "sm", collapsed: { mobile: !opened } }}
      padding="lg"
    >
      <AppShell.Header withBorder>
        <Group h="100%" px="md" justify="space-between">
          <Group gap={8}>
            <IconRadar2 size={26} color="var(--mantine-color-brand-5)" />
            <Title order={4} c="black">
              Radar de Vagas
            </Title>
          </Group>
          <Button
            component="a"
            href={REPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            variant="default"
            leftSection={<IconFileAnalytics size={16} />}
          >
            Relatório HTML
          </Button>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="sm">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            component={RouterLink}
            to={to}
            label={label}
            leftSection={<Icon size={18} />}
            variant="light"
            style={{ borderRadius: "var(--mantine-radius-md)" }}
          />
        ))}
        <Text size="xs" c="dimmed" mt="auto" px="sm">
          Local e privado, em 127.0.0.1
        </Text>
      </AppShell.Navbar>
      <AppShell.Main bg="white">
        <Suspense fallback={<LoadingState />}>
          <Routes>
            <Route path="/" element={<Navigate to="/vagas" replace />} />
            <Route path="/vagas" element={<JobsPage />} />
            <Route path="/candidaturas" element={<ApplicationsPage />} />
            <Route path="/coletar" element={<CollectPage />} />
            <Route path="/agente" element={<AgentPage />} />
            <Route path="/extensao" element={<ExtensionPage />} />
            <Route path="/dados" element={<DataPage />} />
            <Route path="/logs" element={<LogsPage />} />
            <Route path="/perfil" element={<ProfilePage />} />
            <Route path="*" element={<Navigate to="/vagas" replace />} />
          </Routes>
        </Suspense>
      </AppShell.Main>
    </AppShell>
  );
}
