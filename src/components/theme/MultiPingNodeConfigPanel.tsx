import { useCallback, useMemo } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { clsx } from "clsx";
import { NodeConfigModal } from "./NodeConfigModal";
import type { AdminClient, PingTask } from "@/types/komari";
import {
  getVirtualMultiPingTaskName,
  HOMEPAGE_MULTI_PING_TASK_COUNT,
  isVirtualMultiPingTaskId,
  normalizeHomepageMultiPingTaskIds,
  updateMultiPingSlot,
  VIRTUAL_MULTI_PING_TASKS,
  type HomepageMultiPingNodeTaskIds,
} from "@/utils/pingTasks";

interface MultiPingNodeConfigPanelProps {
  open: boolean;
  clients: AdminClient[];
  tasks: PingTask[];
  globalTaskIds: number[];
  nodeTaskIds: HomepageMultiPingNodeTaskIds;
  fakePingForUnbound: boolean;
  saving: boolean;
  saveDisabled: boolean;
  saveError: string | null;
  onChange: (next: HomepageMultiPingNodeTaskIds) => void;
  onClose: () => void;
  onSave: () => Promise<boolean>;
}

export function MultiPingNodeConfigPanel({
  open,
  clients,
  tasks,
  globalTaskIds,
  nodeTaskIds,
  fakePingForUnbound,
  saving,
  saveDisabled,
  saveError,
  onChange,
  onClose,
  onSave,
}: MultiPingNodeConfigPanelProps) {
  const tasksById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const taskClientsById = useMemo(
    () => new Map(tasks.map((task) => [task.id, new Set(task.clients)])),
    [tasks],
  );
  const taskLabel = (taskId: number) =>
    getVirtualMultiPingTaskName(taskId) ?? (tasksById.get(taskId)?.name || `任务 #${taskId}`);
  const isBound = (taskId: number, uuid: string) =>
    taskClientsById.get(taskId)?.has(uuid) ?? false;

  const isClientConfigured = useCallback(
    (client: AdminClient) => client.uuid in nodeTaskIds,
    [nodeTaskIds],
  );

  const getClientSummary = (client: AdminClient) => {
    const effective = nodeTaskIds[client.uuid] ?? globalTaskIds;
    const labels = effective.map(taskLabel).join(" / ");
    const unbound = effective.some(
      (taskId) => !isVirtualMultiPingTaskId(taskId) && !isBound(taskId, client.uuid),
    );
    return [
      client.uuid in nodeTaskIds ? "单独配置" : "全局默认",
      labels,
      unbound && (fakePingForUnbound ? "未绑定将模拟" : "含未绑定"),
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const renderEditor = (client: AdminClient) => {
    const custom = nodeTaskIds[client.uuid];
    const effective = custom ?? globalTaskIds;
    const setCustom = (taskIds: number[]) =>
      onChange({ ...nodeTaskIds, [client.uuid]: taskIds });
    const clearCustom = () => {
      const next = { ...nodeTaskIds };
      delete next[client.uuid];
      onChange(next);
    };

    return (
      <>
        <div className="ping-config-mode" aria-label="三网线路来源">
          <button
            type="button"
            className={clsx(!custom && "is-active")}
            onClick={() => {
              if (custom) clearCustom();
            }}
          >
            全局默认
          </button>
          <button
            type="button"
            className={clsx(custom && "is-active")}
            onClick={() => {
              if (!custom) {
                setCustom(
                  normalizeHomepageMultiPingTaskIds([
                    ...globalTaskIds.filter(
                      (id) => isVirtualMultiPingTaskId(id) || tasksById.has(id),
                    ),
                    ...tasks.map((task) => task.id),
                    ...VIRTUAL_MULTI_PING_TASKS.map((task) => task.id),
                  ]),
                );
              }
            }}
          >
            单独配置
          </button>
        </div>

        {Array.from({ length: HOMEPAGE_MULTI_PING_TASK_COUNT }, (_, slot) => {
          const taskId = effective[slot];
          return (
            <label key={slot} className="ping-config-line">
              <span className="ping-config-line-index">{slot + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  线路 {slot + 1}
                </span>
                {custom ? (
                  <select
                    value={taskId}
                    onChange={(event) =>
                      setCustom(updateMultiPingSlot(custom, slot, Number(event.target.value)))
                    }
                    aria-label={`${client.name} 线路 ${slot + 1}`}
                    className="surface-inset mt-1.5 w-full px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none"
                  >
                    {!isVirtualMultiPingTaskId(taskId) && !tasksById.has(taskId) && (
                      <option value={taskId}>任务 #{taskId}（不可用）</option>
                    )}
                    {tasks.length > 0 && (
                      <optgroup label="探测点">
                        {tasks.map((task) => (
                          <option key={task.id} value={task.id}>
                            {task.name || `任务 #${task.id}`}
                            {!isBound(task.id, client.uuid) && "（未绑定）"}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="不绑定（模拟）">
                      {VIRTUAL_MULTI_PING_TASKS.map((task) => (
                        <option key={task.id} value={task.id}>
                          {task.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                ) : (
                  <span className="mt-1.5 flex min-w-0 items-center gap-2 text-[13px] text-[var(--text-primary)]">
                    <span className="truncate">
                      {taskId == null ? "未设置" : taskLabel(taskId)}
                    </span>
                    {taskId != null &&
                      !isVirtualMultiPingTaskId(taskId) &&
                      !isBound(taskId, client.uuid) && (
                        <span className="ping-config-unbound-tag">未绑定</span>
                      )}
                  </span>
                )}
              </span>
            </label>
          );
        })}

        {custom && (
          <button
            type="button"
            onClick={clearCustom}
            className="theme-manage-button is-compact self-start"
          >
            <RotateCcw size={13} />
            恢复全局默认
          </button>
        )}
      </>
    );
  };

  return (
    <NodeConfigModal
      open={open}
      titleId="multi-ping-config-title"
      badgeIcon={<SlidersHorizontal size={14} />}
      badgeLabel="三网延迟"
      title="按实例配置三网线路"
      clients={clients}
      configuredFilterLabel="单独"
      unconfiguredFilterLabel="默认"
      configuredBadgeLabel="单独"
      saving={saving}
      saveDisabled={saveDisabled}
      saveError={saveError}
      isClientConfigured={isClientConfigured}
      getClientSummary={getClientSummary}
      renderEditor={renderEditor}
      onClose={onClose}
      onSave={onSave}
    />
  );
}
