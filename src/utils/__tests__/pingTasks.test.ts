import { describe, expect, it } from "vitest";
import type { PingTask } from "@/types/komari";
import {
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepageMultiPingTaskIds,
  normalizeHomepagePingNodeTaskIds,
  resolveHomepageMultiPingTaskIds,
  resolveHomepagePingTaskId,
  updateMultiPingSlot,
} from "@/utils/pingTasks";

function task(id: number, weight: number, clients: string[] = []): PingTask {
  return {
    id,
    weight,
    clients,
    name: `Task ${id}`,
    interval: 60,
    loss: 0,
    type: "icmp",
    target: "",
  };
}

describe("homepage single-ping selection", () => {
  it("normalizes manual and explicit-unbound node overrides", () => {
    expect(normalizeHomepagePingNodeTaskIds({
      " node-b ": null,
      "node-a": "7",
      "node-c": 0,
      "": 3,
    })).toEqual({ "node-a": 7, "node-b": null });
  });

  it("automatically selects the first backend-bound task", () => {
    expect(resolveHomepagePingTaskId("node-a", [
      task(1, 30, ["node-a"]),
      task(9, 5, ["node-a"]),
      task(3, 10, ["node-a"]),
    ], {})).toBe(1);
  });

  it("honours manual and explicit-unbound overrides without backend validation", () => {
    const tasks = [task(1, 1, ["node-a"])];
    expect(resolveHomepagePingTaskId("node-a", tasks, { "node-a": 99 })).toBe(99);
    expect(resolveHomepagePingTaskId("node-a", tasks, { "node-a": null })).toBeNull();
  });
});

describe("homepage multi-ping selection", () => {
  it("dedupes, caps and parses task ids including virtual presets", () => {
    expect(normalizeHomepageMultiPingTaskIds(["3", 1, 3, 2, 4, 0, "x", -4])).toEqual([3, 1, 2]);
    expect(normalizeHomepageMultiPingTaskIds(["-1", "-2", "-3", "-4"])).toEqual([-1, -2, -3]);
    expect(normalizeHomepageMultiPingTaskIds("1")).toEqual([]);
  });

  it("keeps only complete per-node overrides and supports virtual presets", () => {
    expect(normalizeHomepageMultiPingNodeTaskIds({
      " node-a ": [4, 5, 6],
      "node-b": [1, 2],
      "node-c": [1, 1, 2],
      "node-d": [-1, "-2", 3],
      "node-e": [-1, -4, 3],
      "": [1, 2, 3],
    })).toEqual({ "node-a": [4, 5, 6], "node-d": [-1, -2, 3] });
  });

  it("prefers the node override over the global default", () => {
    const overrides = { "node-a": [4, 5, 6] };
    expect(resolveHomepageMultiPingTaskIds("node-a", [1, 2, 3], overrides)).toEqual([4, 5, 6]);
    expect(resolveHomepageMultiPingTaskIds("node-b", [1, 2, 3], overrides)).toEqual([1, 2, 3]);
    expect(resolveHomepageMultiPingTaskIds("node-b", [1, 2], overrides)).toEqual([]);
  });

  it("swaps a task already used in another slot", () => {
    expect(updateMultiPingSlot([1, 2, 3], 0, 3)).toEqual([3, 2, 1]);
    expect(updateMultiPingSlot([1, 2, 3], 1, 9)).toEqual([1, 9, 3]);
    expect(updateMultiPingSlot([1, 2], 2, 3)).toEqual([1, 2, 3]);
    expect(updateMultiPingSlot([1, 2, 3], 1, null)).toEqual([1, 3]);
    expect(updateMultiPingSlot([-1, 2, -3], 0, -3)).toEqual([-3, 2, -1]);
    expect(updateMultiPingSlot([1, 2, 3], 1, -2)).toEqual([1, -2, 3]);
  });
});
