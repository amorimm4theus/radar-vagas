// Chaves de cache do TanStack Query.
export const keys = {
  jobs: ["jobs"] as const,
  jobList: (query: string) => ["jobs", "list", query] as const,
  facets: ["facets"] as const,
  profile: ["profile"] as const,
  autoSubmit: ["auto-submit"] as const,
  applyQueue: ["apply-queue"] as const,
  sources: ["sources"] as const,
  runs: ["runs"] as const,
  agent: ["agent"] as const,
  agentRuns: ["agent-runs"] as const,
  agentRun: (id: string) => ["agent-runs", id] as const,
  answers: ["answers"] as const,
  siteNotes: ["site-notes"] as const,
  extensionStatus: ["extension", "status"] as const,
  extensionToken: ["extension", "token"] as const,
  logs: (scope: string) => ["logs", scope] as const,
};
