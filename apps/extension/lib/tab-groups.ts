/** Subconjunto de chrome.tabs/tabGroups usado aqui (facilita o teste com fakes). */
export interface GroupApi {
  group(opts: {
    tabIds: number[];
    groupId?: number;
    createProperties?: { windowId?: number };
  }): Promise<number>;
  query(info: { title?: string; windowId?: number }): Promise<Array<{ id: number }>>;
  update(groupId: number, props: { title?: string; color?: string }): Promise<unknown>;
}

export const GROUP_COLOR = "cyan";

/** Põe a aba no grupo `title` da janela, reutilizando o grupo existente com o mesmo título. */
export async function addToGroup(
  api: GroupApi,
  tabId: number,
  windowId: number,
  title: string,
): Promise<number> {
  const [existing] = await api.query({ title, windowId });
  if (existing) {
    await api.group({ tabIds: [tabId], groupId: existing.id });
    return existing.id;
  }
  const groupId = await api.group({ tabIds: [tabId], createProperties: { windowId } });
  await api.update(groupId, { title, color: GROUP_COLOR });
  return groupId;
}
