import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useMinuteClock } from "@/hooks/useClock";
import { useVisibleNodeUuids } from "@/hooks/useNode";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useHiddenNodeUuids } from "@/hooks/useVisibleNodes";
import { getPingOverview, getPublicPingTasks } from "@/services/api";
import type {
  HomepagePingLine,
  PingOverviewBucket,
  PingOverviewItem,
  PingOverviewTaskLoadState,
  PingRecord,
  PingTask,
} from "@/types/komari";
import { withTimeoutSignal } from "@/utils/abort";
import { parseTimestampMs } from "@/utils/format";
import {
  getVirtualMultiPingTaskName,
  HOMEPAGE_MULTI_PING_TASK_COUNT,
  isVirtualMultiPingTaskId,
  resolveHomepageMultiPingTaskIds,
  resolveHomepagePingTaskId,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingNodeTaskIds,
} from "@/utils/pingTasks";

const DEFAULT_PING_REFRESH_INTERVAL = 60_000;
const MIN_PING_REFRESH_INTERVAL = 10_000;
const MAX_PING_REFRESH_INTERVAL = 300_000;
const MAX_VISIBLE_HOMEPAGE_PING_BUCKETS = 24;
const PING_REQUEST_TIMEOUT_MS = 35_000;
const PUBLIC_PING_TASKS_TTL_MS = 60_000;
const MAX_TARGETED_OVERVIEW_TASKS = 6;

const EMPTY_PING: PingOverviewItem = {
  client: "",
  isAssigned: false,
  loadState: "pending",
  lastValue: null,
  samples: [],
  max: 1,
  loss: null,
};
const EMPTY_PING_LINES: HomepagePingLine[] = [];
const EMPTY_PING_BUCKETS: PingOverviewBucket[] = [];

type Listener = () => void;

export interface HomepagePingSelection {
  singleOverrides?: HomepagePingNodeTaskIds;
  multiEnabled?: boolean;
  multiTaskIds?: number[];
  nodeMultiTaskIds?: HomepageMultiPingNodeTaskIds;
}

function isMultiSelectionActive({ multiEnabled, multiTaskIds }: HomepagePingSelection) {
  return multiEnabled === true && multiTaskIds?.length === HOMEPAGE_MULTI_PING_TASK_COUNT;
}

function normalizeRefreshInterval(seconds: number) {
  return Math.min(
    MAX_PING_REFRESH_INTERVAL,
    Math.max(MIN_PING_REFRESH_INTERVAL, seconds * 1000),
  );
}

function normalizeVisibleUuids(uuids: string[]) {
  return Array.from(new Set(uuids.filter(Boolean))).sort((left, right) =>
    left.localeCompare(right),
  );
}

function buildRequestKey(clientUuids: string[], selection: HomepagePingSelection) {
  const visible = new Set(clientUuids);
  if (isMultiSelectionActive(selection)) {
    const overrides = Object.entries(selection.nodeMultiTaskIds ?? {}).filter(([uuid]) =>
      visible.has(uuid),
    );
    return JSON.stringify(["multi", clientUuids, selection.multiTaskIds, overrides]);
  }
  const overrides = Object.entries(selection.singleOverrides ?? {}).filter(([uuid]) =>
    visible.has(uuid),
  );
  return JSON.stringify(["single", clientUuids, overrides]);
}

function equalSamples(left: PingOverviewItem["samples"], right: PingOverviewItem["samples"]) {
  return (
    left === right ||
    (left.length === right.length &&
      left.every(
        (sample, index) =>
          sample.time === right[index].time && sample.value === right[index].value,
      ))
  );
}

function equalPingItem(left: PingOverviewItem, right: PingOverviewItem) {
  return (
    left === right ||
    (left.client === right.client &&
      left.isAssigned === right.isAssigned &&
      left.taskName === right.taskName &&
      left.loadState === right.loadState &&
      left.lastValue === right.lastValue &&
      left.max === right.max &&
      left.loss === right.loss &&
      equalSamples(left.samples, right.samples))
  );
}

function equalPingLine(left: HomepagePingLine, right: HomepagePingLine) {
  return left.taskId === right.taskId && equalPingItem(left, right);
}

function equalPingLines(left: HomepagePingLine[], right: HomepagePingLine[]) {
  return (
    left === right ||
    (left.length === right.length &&
      left.every((line, index) => equalPingLine(line, right[index])))
  );
}

export function buildPingOverviewItems(
  taskId: number,
  records: PingRecord[],
  taskName?: string,
) {
  const grouped = new Map<string, PingRecord[]>();
  for (const record of records) {
    if (record.task_id !== taskId || !record.client) continue;
    const current = grouped.get(record.client);
    if (current) current.push(record);
    else grouped.set(record.client, [record]);
  }

  const result = new Map<string, PingOverviewItem>();
  for (const [client, clientRecords] of grouped) {
    const sorted = clientRecords
      .map((record) => ({ record, time: parseTimestampMs(record.time) }))
      .sort((left, right) => left.time - right.time);
    const samples: PingOverviewItem["samples"] = [];
    let max = 1;
    let lost = 0;
    for (const { record, time } of sorted) {
      if (time > 0) samples.push({ time, value: record.value });
      if (record.value < 0) lost += 1;
      else if (record.value > max) max = record.value;
    }
    const latest = sorted.at(-1)?.record;
    result.set(client, {
      client,
      isAssigned: true,
      taskName,
      loadState: "ready",
      lastValue: latest && latest.value >= 0 ? latest.value : null,
      samples,
      max,
      loss: (lost / sorted.length) * 100,
    });
  }
  return result;
}

function emptyPing(
  client: string,
  isAssigned: boolean,
  loadState: PingOverviewTaskLoadState = "ready",
  taskName?: string,
): PingOverviewItem {
  return {
    client,
    isAssigned,
    taskName,
    loadState,
    lastValue: null,
    samples: [],
    max: 1,
    loss: null,
  };
}

export function emptyPingLine(
  client: string,
  taskId: number,
  isAssigned: boolean,
  loadState: PingOverviewTaskLoadState,
  taskName = `任务 #${taskId}`,
): HomepagePingLine {
  return { ...emptyPing(client, isAssigned, loadState, taskName), taskId, taskName };
}

interface PingOverviewMapResult {
  assignmentKey: string;
  intervalMs: number;
  singleItems: Map<string, PingOverviewItem>;
  multiLines: Map<string, HomepagePingLine[]>;
  selectedTaskIdsByClient: Map<string, number>;
}

let cachedPublicTasks: { tasks: PingTask[]; expiresAt: number } | null = null;
let inFlightPublicTasksPromise: Promise<PingTask[]> | null = null;
let inFlightPublicTasksController: AbortController | null = null;
let publicTasksCacheEpoch = 0;

export function resetHomepagePingTasksCache() {
  publicTasksCacheEpoch += 1;
  cachedPublicTasks = null;
  inFlightPublicTasksPromise = null;
  inFlightPublicTasksController?.abort();
  inFlightPublicTasksController = null;
}

async function loadCachedPublicPingTasks(options?: { signal?: AbortSignal }): Promise<PingTask[]> {
  if (cachedPublicTasks && cachedPublicTasks.expiresAt > Date.now()) {
    return cachedPublicTasks.tasks;
  }
  if (options?.signal?.aborted) {
    throw options.signal.reason ?? new DOMException("Aborted", "AbortError");
  }

  if (!inFlightPublicTasksPromise) {
    const requestEpoch = publicTasksCacheEpoch;
    const controller = new AbortController();
    inFlightPublicTasksController = controller;
    const requestPromise = getPublicPingTasks({ signal: controller.signal })
      .then((tasks) => {
        if (requestEpoch === publicTasksCacheEpoch) {
          cachedPublicTasks = {
            tasks,
            expiresAt: Date.now() + PUBLIC_PING_TASKS_TTL_MS,
          };
        }
        return tasks;
      })
      .finally(() => {
        if (inFlightPublicTasksPromise === requestPromise) {
          inFlightPublicTasksPromise = null;
        }
        if (inFlightPublicTasksController === controller) {
          inFlightPublicTasksController = null;
        }
      });
    inFlightPublicTasksPromise = requestPromise;
  }

  const activePromise = inFlightPublicTasksPromise;
  if (!options?.signal) return await activePromise;
  return await new Promise<PingTask[]>((resolve, reject) => {
    const onAbort = () =>
      reject(options.signal?.reason ?? new DOMException("Aborted", "AbortError"));
    options.signal?.addEventListener("abort", onAbort, { once: true });
    activePromise
      .then(resolve, reject)
      .finally(() => options.signal?.removeEventListener("abort", onAbort));
  });
}

export async function buildPingOverviewMap(
  hours: number,
  clientUuids: string[],
  selection: HomepagePingSelection = {},
  signal?: AbortSignal,
  loadOverview: typeof getPingOverview = getPingOverview,
  loadTasks: typeof getPublicPingTasks = loadCachedPublicPingTasks,
): Promise<PingOverviewMapResult> {
  const uuids = normalizeVisibleUuids(clientUuids);
  const assignmentKey = buildRequestKey(uuids, selection);
  const multiActive = isMultiSelectionActive(selection);
  const singleItems = new Map<string, PingOverviewItem>();
  const multiLines = new Map<string, HomepagePingLine[]>();
  const selectedTaskIdsByClient = new Map<string, number>();
  if (uuids.length === 0) {
    return {
      assignmentKey,
      intervalMs: DEFAULT_PING_REFRESH_INTERVAL,
      singleItems,
      multiLines,
      selectedTaskIdsByClient,
    };
  }

  const multiTaskIdsByClient = new Map<string, number[]>();
  const uuidsByTask = new Map<number, string[]>();
  const assign = (taskId: number, uuid: string) => {
    const assigned = uuidsByTask.get(taskId);
    if (assigned) assigned.push(uuid);
    else uuidsByTask.set(taskId, [uuid]);
  };
  let selectedTaskIds: number[] = [];

  if (multiActive) {
    for (const uuid of uuids) {
      const taskIds = resolveHomepageMultiPingTaskIds(
        uuid,
        selection.multiTaskIds ?? [],
        selection.nodeMultiTaskIds ?? {},
      );
      multiTaskIdsByClient.set(uuid, taskIds);
      for (const taskId of taskIds) {
        if (!isVirtualMultiPingTaskId(taskId)) assign(taskId, uuid);
      }
    }
    selectedTaskIds = [...uuidsByTask.keys()].sort((left, right) => left - right);
  }

  const { tasks, records } =
    multiActive && selectedTaskIds.length === 0
      ? { tasks: [] as PingTask[], records: [] as PingRecord[] }
      : await withTimeoutSignal(
          async (requestSignal) => {
            const loadedTasks = await loadTasks({ signal: requestSignal });
            if (!multiActive) {
              for (const uuid of uuids) {
                const taskId = resolveHomepagePingTaskId(
                  uuid,
                  loadedTasks,
                  selection.singleOverrides ?? {},
                );
                if (taskId == null) continue;
                selectedTaskIdsByClient.set(uuid, taskId);
                assign(taskId, uuid);
              }
              selectedTaskIds = [...uuidsByTask.keys()].sort((left, right) => left - right);
            }

            if (selectedTaskIds.length === 0) return { tasks: loadedTasks, records: [] };

            const targeted =
              selectedTaskIds.length <= MAX_TARGETED_OVERVIEW_TASKS &&
              (multiActive ||
                selectedTaskIds.length === 1 ||
                selectedTaskIds.length < loadedTasks.length);
            if (targeted) {
              const responses = await Promise.all(
                selectedTaskIds.map((taskId) =>
                  loadOverview(hours, taskId, {
                    signal: requestSignal,
                    entityIds: uuidsByTask.get(taskId),
                  }),
                ),
              );
              return { tasks: loadedTasks, records: responses.flatMap((response) => response.records) };
            }
            const response = await loadOverview(hours, undefined, {
              signal: requestSignal,
              entityIds: uuids,
            });
            return { tasks: loadedTasks, records: response.records };
          },
          PING_REQUEST_TIMEOUT_MS,
          signal,
        );

  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const clientSetByTask = new Map(tasks.map((task) => [task.id, new Set(task.clients)]));
  const taskName = (taskId: number) =>
    taskById.get(taskId)?.name.trim() || `任务 #${taskId}`;
  const itemsByTask = new Map(
    selectedTaskIds.map((taskId) => [
      taskId,
      buildPingOverviewItems(taskId, records, taskName(taskId)),
    ]),
  );

  for (const uuid of uuids) {
    if (multiActive) {
      multiLines.set(
        uuid,
        multiTaskIdsByClient.get(uuid)!.map((taskId) => {
          const virtualName = getVirtualMultiPingTaskName(taskId);
          if (virtualName) return emptyPingLine(uuid, taskId, false, "ready", virtualName);
          const loaded = itemsByTask.get(taskId)!.get(uuid);
          return loaded
            ? { ...loaded, taskId, taskName: taskName(taskId) }
            : emptyPingLine(
                uuid,
                taskId,
                clientSetByTask.get(taskId)?.has(uuid) ?? false,
                "ready",
                taskName(taskId),
              );
        }),
      );
      continue;
    }
    const taskId = selectedTaskIdsByClient.get(uuid);
    singleItems.set(
      uuid,
      taskId == null
        ? emptyPing(uuid, false)
        : (itemsByTask.get(taskId)!.get(uuid) ??
            emptyPing(uuid, true, "ready", taskName(taskId))),
    );
  }

  const intervals = selectedTaskIds.map((taskId) => {
    const interval = taskById.get(taskId)?.interval;
    return interval == null ? DEFAULT_PING_REFRESH_INTERVAL : normalizeRefreshInterval(interval);
  });

  return {
    assignmentKey,
    intervalMs: intervals.length ? Math.min(...intervals) : DEFAULT_PING_REFRESH_INTERVAL,
    singleItems,
    multiLines,
    selectedTaskIdsByClient,
  };
}

interface PingOverviewStoreState {
  assignmentKey: string;
  intervalMs: number;
  singleItems: Map<string, PingOverviewItem>;
  multiLines: Map<string, HomepagePingLine[]>;
}

let pingOverviewState: PingOverviewStoreState = {
  assignmentKey: "",
  intervalMs: DEFAULT_PING_REFRESH_INTERVAL,
  singleItems: new Map(),
  multiLines: new Map(),
};
let scheduledVisibleUuids: string[] = [];
let scheduledVisibleKey = "";
let scheduledSelection: HomepagePingSelection = {};
let scheduledSelectionKey = "";
let pingRefreshTimer: number | null = null;
let pingAbortController: AbortController | null = null;
let pingRefreshInFlight = false;
let pingPollingDisposed = false;
let activeConsumers = 0;
const pingListeners = new Map<string, Set<Listener>>();

function notifyPingListeners(uuids: Iterable<string>) {
  for (const uuid of uuids) {
    for (const listener of pingListeners.get(uuid) ?? []) listener();
  }
}

function reconcile<T>(
  previous: Map<string, T>,
  incoming: Map<string, T>,
  equal: (left: T, right: T) => boolean,
  touched: Set<string>,
) {
  const next = new Map<string, T>();
  for (const [uuid, value] of incoming) {
    const previousValue = previous.get(uuid);
    if (previousValue !== undefined && equal(previousValue, value)) {
      next.set(uuid, previousValue);
    } else {
      next.set(uuid, value);
      touched.add(uuid);
    }
  }
  for (const uuid of previous.keys()) {
    if (!next.has(uuid)) touched.add(uuid);
  }
  return next;
}

function commitPingOverview(
  assignmentKey: string,
  intervalMs: number,
  singleItems: Map<string, PingOverviewItem>,
  multiLines: Map<string, HomepagePingLine[]>,
) {
  const touched = new Set<string>();
  const nextSingle = reconcile(pingOverviewState.singleItems, singleItems, equalPingItem, touched);
  const nextMulti = reconcile(pingOverviewState.multiLines, multiLines, equalPingLines, touched);
  const metadataChanged =
    pingOverviewState.assignmentKey !== assignmentKey ||
    pingOverviewState.intervalMs !== intervalMs;
  if (!metadataChanged && touched.size === 0) return;
  pingOverviewState = {
    assignmentKey,
    intervalMs,
    singleItems: nextSingle,
    multiLines: nextMulti,
  };
  notifyPingListeners(touched);
}

function schedulePingRefresh(intervalMs: number) {
  if (pingRefreshTimer != null) window.clearTimeout(pingRefreshTimer);
  pingRefreshTimer = null;
  if (pingPollingDisposed || activeConsumers <= 0 || scheduledVisibleUuids.length === 0) {
    return;
  }
  pingRefreshTimer = window.setTimeout(() => {
    pingRefreshTimer = null;
    void refreshPingOverview();
  }, intervalMs);
}

function stopPingPolling() {
  if (pingRefreshTimer != null) window.clearTimeout(pingRefreshTimer);
  pingRefreshTimer = null;
  pingAbortController?.abort();
  pingAbortController = null;
  resetHomepagePingTasksCache();
}

function markPingRefreshFailed() {
  const failedSingle = new Map<string, PingOverviewItem>();
  for (const [uuid, item] of pingOverviewState.singleItems) {
    failedSingle.set(uuid, item.isAssigned ? { ...item, loadState: "error" } : item);
  }
  const failedMulti = new Map<string, HomepagePingLine[]>();
  for (const [uuid, lines] of pingOverviewState.multiLines) {
    failedMulti.set(
      uuid,
      lines.map((line) => (line.isAssigned ? { ...line, loadState: "error" } : line)),
    );
  }
  commitPingOverview(
    pingOverviewState.assignmentKey,
    pingOverviewState.intervalMs,
    failedSingle,
    failedMulti,
  );
}

async function refreshPingOverview() {
  if (pingPollingDisposed || pingRefreshInFlight || activeConsumers <= 0) return;
  if (scheduledVisibleUuids.length === 0) return;

  pingRefreshInFlight = true;
  const visibleKey = scheduledVisibleKey;
  const selectionKey = scheduledSelectionKey;
  const controller = new AbortController();
  pingAbortController = controller;
  const isCurrent = () =>
    !controller.signal.aborted &&
    visibleKey === scheduledVisibleKey &&
    selectionKey === scheduledSelectionKey;

  try {
    const result = await buildPingOverviewMap(
      1,
      scheduledVisibleUuids,
      scheduledSelection,
      controller.signal,
    );
    if (!isCurrent()) return;
    commitPingOverview(
      result.assignmentKey,
      result.intervalMs,
      result.singleItems,
      result.multiLines,
    );
    schedulePingRefresh(result.intervalMs);
  } catch {
    if (!isCurrent()) return;
    markPingRefreshFailed();
    schedulePingRefresh(DEFAULT_PING_REFRESH_INTERVAL);
  } finally {
    pingRefreshInFlight = false;
    if (pingAbortController === controller) pingAbortController = null;
    if (
      activeConsumers > 0 &&
      scheduledVisibleUuids.length > 0 &&
      pingRefreshTimer == null
    ) {
      void refreshPingOverview();
    }
  }
}

function ensurePingOverviewStarted(visibleUuids: string[], selection: HomepagePingSelection) {
  const uuids = normalizeVisibleUuids(visibleUuids);
  const visibleKey = uuids.join("|");
  const selectionKey = buildRequestKey(uuids, selection);

  if (visibleKey !== scheduledVisibleKey || selectionKey !== scheduledSelectionKey) {
    const previousOverrides = scheduledSelection.singleOverrides ?? {};
    const nextOverrides = selection.singleOverrides ?? {};
    scheduledVisibleUuids = uuids;
    scheduledVisibleKey = visibleKey;
    scheduledSelection = selection;
    scheduledSelectionKey = selectionKey;
    pingAbortController?.abort();
    if (pingRefreshTimer != null) window.clearTimeout(pingRefreshTimer);
    pingRefreshTimer = null;

    const preservedSingle = new Map<string, PingOverviewItem>();
    const preservedMulti = new Map<string, HomepagePingLine[]>();
    for (const uuid of uuids) {
      if (isMultiSelectionActive(selection)) {
        const previousLines = pingOverviewState.multiLines.get(uuid);
        const taskIds = resolveHomepageMultiPingTaskIds(
          uuid,
          selection.multiTaskIds ?? [],
          selection.nodeMultiTaskIds ?? {},
        );
        preservedMulti.set(
          uuid,
          taskIds.map((taskId) => {
            const virtualName = getVirtualMultiPingTaskName(taskId);
            if (virtualName) return emptyPingLine(uuid, taskId, false, "ready", virtualName);
            return (
              previousLines?.find((line) => line.taskId === taskId) ??
              emptyPingLine(uuid, taskId, true, "pending")
            );
          }),
        );
        continue;
      }
      const existing = pingOverviewState.singleItems.get(uuid);
      if (
        existing &&
        previousOverrides[uuid] === nextOverrides[uuid] &&
        uuid in previousOverrides === uuid in nextOverrides
      ) {
        preservedSingle.set(uuid, existing);
      }
    }
    commitPingOverview(
      selectionKey,
      DEFAULT_PING_REFRESH_INTERVAL,
      preservedSingle,
      preservedMulti,
    );
  }

  if (uuids.length > 0 && !pingRefreshInFlight && pingRefreshTimer == null) {
    void refreshPingOverview();
  }
}

function subscribeToPingItem(uuid: string, listener: Listener) {
  let listeners = pingListeners.get(uuid);
  if (!listeners) {
    listeners = new Set();
    pingListeners.set(uuid, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) pingListeners.delete(uuid);
  };
}

export function useHomepagePingOverview() {
  const { data: me } = useAuth();
  const visibleUuids = useVisibleNodeUuids(me?.logged_in === true);
  const hiddenUuids = useHiddenNodeUuids();
  const {
    isReady,
    homepagePingNodeTaskIds,
    enableHomepageMultiPing,
    homepageMultiPingTaskIds,
    homepageMultiPingNodeTaskIds,
  } = useThemeSettings();
  const effectiveUuids = useMemo(
    () => visibleUuids.filter((uuid) => !hiddenUuids.has(uuid)),
    [hiddenUuids, visibleUuids],
  );
  const selection = useMemo<HomepagePingSelection>(
    () => ({
      singleOverrides: homepagePingNodeTaskIds,
      multiEnabled: enableHomepageMultiPing,
      multiTaskIds: homepageMultiPingTaskIds,
      nodeMultiTaskIds: homepageMultiPingNodeTaskIds,
    }),
    [
      enableHomepageMultiPing,
      homepageMultiPingNodeTaskIds,
      homepageMultiPingTaskIds,
      homepagePingNodeTaskIds,
    ],
  );

  useLayoutEffect(() => {
    if (!isReady) return;
    activeConsumers += 1;
    ensurePingOverviewStarted(effectiveUuids, selection);
    return () => {
      activeConsumers -= 1;
      if (activeConsumers === 0) stopPingPolling();
    };
  }, [effectiveUuids, isReady, selection]);
}

export function useNodePingOverview(uuid: string, enabled = true): PingOverviewItem {
  const subscribe = useCallback(
    (listener: Listener) => (enabled ? subscribeToPingItem(uuid, listener) : () => undefined),
    [enabled, uuid],
  );
  const getSnapshot = useCallback(
    () => (enabled ? (pingOverviewState.singleItems.get(uuid) ?? EMPTY_PING) : EMPTY_PING),
    [enabled, uuid],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useNodePingOverviewLines(uuid: string, enabled = true): HomepagePingLine[] {
  const subscribe = useCallback(
    (listener: Listener) => (enabled ? subscribeToPingItem(uuid, listener) : () => undefined),
    [enabled, uuid],
  );
  const getSnapshot = useCallback(
    () =>
      enabled ? (pingOverviewState.multiLines.get(uuid) ?? EMPTY_PING_LINES) : EMPTY_PING_LINES,
    [enabled, uuid],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function buildPingBuckets(
  ping: Pick<PingOverviewItem, "samples">,
  count = MAX_VISIBLE_HOMEPAGE_PING_BUCKETS,
  now = Date.now(),
): PingOverviewBucket[] {
  const totalWindowMs = 60 * 60 * 1000;
  const bucketMs = totalWindowMs / count;
  const windowStart = now - totalWindowMs;
  const totals = new Array<number>(count).fill(0);
  const losts = new Array<number>(count).fill(0);
  const positiveSums = new Array<number>(count).fill(0);
  const positiveCounts = new Array<number>(count).fill(0);

  for (const sample of ping.samples) {
    if (sample.time < windowStart || sample.time > now) continue;
    const bucketIndex = Math.min(count - 1, Math.floor((sample.time - windowStart) / bucketMs));
    totals[bucketIndex] += 1;
    if (sample.value < 0) losts[bucketIndex] += 1;
    else {
      positiveSums[bucketIndex] += sample.value;
      positiveCounts[bucketIndex] += 1;
    }
  }

  return Array.from({ length: count }, (_, index) => {
    const startAt = windowStart + index * bucketMs;
    return {
      index,
      value: positiveCounts[index] > 0 ? positiveSums[index] / positiveCounts[index] : null,
      loss: totals[index] > 0 ? (losts[index] / totals[index]) * 100 : null,
      total: totals[index],
      lost: losts[index],
      startAt,
      endAt: startAt + bucketMs,
    };
  });
}

export function usePingBuckets(
  ping: Pick<PingOverviewItem, "samples">,
  count?: number,
  enabled = true,
): PingOverviewBucket[] {
  const { samples } = ping;
  const now = useMinuteClock(enabled);
  return useMemo(
    () => (enabled ? buildPingBuckets({ samples }, count, now) : EMPTY_PING_BUCKETS),
    [count, enabled, now, samples],
  );
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    pingPollingDisposed = true;
    activeConsumers = 0;
    stopPingPolling();
  });
}
