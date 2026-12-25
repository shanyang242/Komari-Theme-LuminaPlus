import { memo, useState } from "react";
import { clsx } from "clsx";
import { useMetricColorsVersion } from "@/hooks/useMetricColors";
import { usePreferences } from "@/hooks/usePreferences";
import type { HomepagePingDisplayLine } from "@/types/komari";
import { latencyHeatColor, lossHeatColor } from "@/utils/metricTone";
import { HealthBars } from "./HealthBars";
import { HealthBucketTooltip } from "./HealthBucketTooltip";
import { formatHealthBucketTooltip } from "./pingBucketText";

type Density = "large" | "compact";
type Metric = "latency" | "loss";

const MultiPingMetricRow = memo(function MultiPingMetricRow({
  line,
  metric,
  showLabel,
  density,
  redrawKey,
}: {
  line: HomepagePingDisplayLine;
  metric: Metric;
  showLabel: boolean;
  density: Density;
  redrawKey: string;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const value = metric === "latency" ? line.lastValue : line.loss;
  const display =
    value != null
      ? metric === "latency"
        ? Math.round(value)
        : value.toFixed(1)
      : line.loadState === "pending"
        ? "..."
        : line.loadState === "error"
          ? "!"
          : "—";
  const bucket = hoveredIndex == null ? null : line.buckets[hoveredIndex];
  const color =
    value == null
      ? "var(--text-tertiary)"
      : metric === "latency"
        ? latencyHeatColor(value)
        : lossHeatColor(value);

  return (
    <div className="multi-ping-metric-row" title={line.taskName}>
      <div
        className={clsx("multi-ping-metric-head", !showLabel && "is-value-only")}
      >
        {metric === "latency" ? (
          <span className="multi-ping-name-wrap">
            <span className="multi-ping-name">{line.taskName}</span>
            {!line.isAssigned && <span className="multi-ping-unassigned">未绑定</span>}
          </span>
        ) : showLabel && <span className="multi-ping-name">丢包</span>}
        <strong className="multi-ping-value tabular" style={{ color }}>
          {display}
          {value != null && <small>{metric === "latency" ? "ms" : "%"}</small>}
        </strong>
      </div>
      <span className="multi-ping-buckets">
        <HealthBars
          kind={metric}
          buckets={line.buckets}
          redrawKey={redrawKey}
          height={density === "compact" ? 9 : 11}
          onHoverIndex={setHoveredIndex}
        />
        <HealthBucketTooltip
          text={bucket ? formatHealthBucketTooltip(bucket, metric) : null}
          index={hoveredIndex}
          count={line.buckets.length}
        />
      </span>
    </div>
  );
});

export const MultiPingStatus = memo(function MultiPingStatus({
  lines,
  density,
  className,
}: {
  lines: HomepagePingDisplayLine[];
  density: Density;
  className?: string;
}) {
  const { resolvedAppearance } = usePreferences();
  const colorsVersion = useMetricColorsVersion();
  const redrawKey = `${resolvedAppearance}:${colorsVersion}`;

  return (
    <div
      className={clsx("multi-ping-status", `is-${density}`, className)}
      role="group"
      aria-label="三网延迟与丢包"
    >
      {(["latency", "loss"] as const).map((metric) => (
        <div key={metric} className="multi-ping-column">
          {lines.map((line, index) => (
            <MultiPingMetricRow
              key={line.taskId}
              line={line}
              metric={metric}
              showLabel={metric === "latency" || index === 0}
              density={density}
              redrawKey={redrawKey}
            />
          ))}
        </div>
      ))}
    </div>
  );
});
