import type { PingTask } from "@/types/komari";

export const HOMEPAGE_MULTI_PING_TASK_COUNT = 3;

export const VIRTUAL_MULTI_PING_TASKS = [
  { id: -1, name: "CMCC" },
  { id: -2, name: "CUCC" },
  { id: -3, name: "CTCC" },
] as const;

const VIRTUAL_MULTI_PING_NAMES = new Map<number, string>(
  VIRTUAL_MULTI_PING_TASKS.map((task) => [task.id, task.name]),
);

export type HomepagePingNodeTaskIds = Record<string, number | null>;
export type HomepageMultiPingNodeTaskIds = Record<string, number[]>;

export function isVirtualMultiPingTaskId(taskId: number) {
  return VIRTUAL_MULTI_PING_NAMES.has(taskId);
}

export function getVirtualMultiPingTaskName(taskId: number) {
  return VIRTUAL_MULTI_PING_NAMES.get(taskId);
}

function parseTaskId(value: unknown, allowVirtual = false) {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^-?\d+$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
  if (!Number.isSafeInteger(parsed)) return null;
  if (parsed > 0) return parsed;
  return allowVirtual && VIRTUAL_MULTI_PING_NAMES.has(parsed) ? parsed : null;
}

export function normalizeHomepagePingNodeTaskIds(
  value: unknown,
): HomepagePingNodeTaskIds {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const result: HomepagePingNodeTaskIds = {};
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([left], [right]) => left.trim().localeCompare(right.trim()),
  );
  for (const [rawUuid, rawTaskId] of entries) {
    const uuid = rawUuid.trim();
    if (!uuid) continue;
    if (rawTaskId === null) {
      result[uuid] = null;
      continue;
    }
    const taskId = parseTaskId(rawTaskId);
    if (taskId != null) result[uuid] = taskId;
  }
  return result;
}

export function normalizeHomepageMultiPingTaskIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const taskIds = new Set<number>();
  for (const raw of value) {
    const taskId = parseTaskId(raw, true);
    if (taskId != null) taskIds.add(taskId);
    if (taskIds.size === HOMEPAGE_MULTI_PING_TASK_COUNT) break;
  }
  return [...taskIds];
}

export function normalizeHomepageMultiPingNodeTaskIds(
  value: unknown,
): HomepageMultiPingNodeTaskIds {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const result: HomepageMultiPingNodeTaskIds = {};
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([left], [right]) => left.trim().localeCompare(right.trim()),
  );
  for (const [rawUuid, rawTaskIds] of entries) {
    const uuid = rawUuid.trim();
    const taskIds = normalizeHomepageMultiPingTaskIds(rawTaskIds);
    if (uuid && taskIds.length === HOMEPAGE_MULTI_PING_TASK_COUNT) {
      result[uuid] = taskIds;
    }
  }
  return result;
}

export function resolveHomepagePingTaskId(
  clientUuid: string,
  tasks: PingTask[],
  overrides: HomepagePingNodeTaskIds,
): number | null {
  if (!clientUuid) return null;
  if (clientUuid in overrides) return overrides[clientUuid];
  return tasks.find((task) => task.clients.includes(clientUuid))?.id ?? null;
}

const NO_TASK_IDS: number[] = [];

export function resolveHomepageMultiPingTaskIds(
  clientUuid: string,
  globalTaskIds: number[],
  nodeTaskIds: HomepageMultiPingNodeTaskIds,
): number[] {
  const override = nodeTaskIds[clientUuid];
  if (override?.length === HOMEPAGE_MULTI_PING_TASK_COUNT) return override;
  return globalTaskIds.length === HOMEPAGE_MULTI_PING_TASK_COUNT
    ? globalTaskIds
    : NO_TASK_IDS;
}

export function updateMultiPingSlot(
  taskIds: readonly number[],
  slot: number,
  nextTaskId: number | null,
): number[] {
  const next = [...taskIds];
  if (nextTaskId == null) {
    next.splice(slot, 1);
    return normalizeHomepageMultiPingTaskIds(next);
  }
  const previousTaskId = next[slot];
  const occupiedSlot = next.indexOf(nextTaskId);
  next[slot] = nextTaskId;
  if (occupiedSlot >= 0 && occupiedSlot !== slot) {
    if (previousTaskId != null) next[occupiedSlot] = previousTaskId;
    else next.splice(occupiedSlot, 1);
  }
  return normalizeHomepageMultiPingTaskIds(next);
}
