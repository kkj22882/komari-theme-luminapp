import { memo } from "react";

/**
 * 与四档视图结构 1:1 对应的骨架屏：
 * 避免加载态高度跳变，并在真实内容挂载后配合 `.content-enter` 平滑淡入。
 */

export const NodeCardSkeleton = memo(function NodeCardSkeleton() {
  return (
    <article
      className="server-card node-card-skeleton is-large"
      aria-busy="true"
      aria-label="加载节点中"
    >
      <div className="server-card-content">
        <div className="skeleton-header">
          <div className="skeleton-title-group">
            <div className="skeleton-title-row">
              <span className="skeleton-block skeleton-flag" />
              <span className="skeleton-block skeleton-title" />
            </div>
            <span className="skeleton-block skeleton-subtitle" />
          </div>
          <div className="skeleton-actions">
            <span className="skeleton-block skeleton-icon" />
            <span className="skeleton-block skeleton-icon" />
          </div>
        </div>

        <div className="server-card-stack">
          <div className="card-metric-section server-metric-grid">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="skeleton-metric-item">
                <div className="skeleton-metric-head">
                  <span className="skeleton-block skeleton-label" />
                  <span className="skeleton-block skeleton-value" />
                </div>
                <span className="skeleton-block skeleton-bar" />
              </div>
            ))}
          </div>

          <div className="card-metric-section skeleton-two-col">
            <div className="skeleton-traffic-col">
              <div className="skeleton-metric-head">
                <span className="skeleton-block skeleton-label" />
                <span className="skeleton-block skeleton-value" />
              </div>
              <span className="skeleton-block skeleton-bar-sm" />
            </div>
            <div className="skeleton-traffic-col">
              <div className="skeleton-metric-head">
                <span className="skeleton-block skeleton-label" />
                <span className="skeleton-block skeleton-value" />
              </div>
              <span className="skeleton-block skeleton-bar-sm" />
            </div>
          </div>

          <div className="card-metric-section skeleton-quota">
            <div className="skeleton-metric-head">
              <span className="skeleton-block skeleton-label-wide" />
              <span className="skeleton-block skeleton-value-wide" />
            </div>
            <span className="skeleton-block skeleton-bar-sm" />
          </div>

          <div className="card-metric-section skeleton-two-col">
            <div className="skeleton-health-col">
              <div className="skeleton-metric-head">
                <span className="skeleton-block skeleton-label" />
                <span className="skeleton-block skeleton-value" />
              </div>
              <span className="skeleton-block skeleton-chart" />
            </div>
            <div className="skeleton-health-col">
              <div className="skeleton-metric-head">
                <span className="skeleton-block skeleton-label" />
                <span className="skeleton-block skeleton-value" />
              </div>
              <span className="skeleton-block skeleton-chart" />
            </div>
          </div>
        </div>

        <div className="server-card-footer skeleton-footer">
          <span className="skeleton-block skeleton-footer-item" />
          <span className="skeleton-block skeleton-footer-item" />
        </div>
      </div>
    </article>
  );
});

export const CompactNodeCardSkeleton = memo(function CompactNodeCardSkeleton() {
  return (
    <article
      className="compact-node-card node-card-skeleton is-compact"
      aria-busy="true"
      aria-label="加载节点中"
    >
      <div className="skeleton-header">
        <div className="skeleton-title-row">
          <span className="skeleton-block skeleton-flag" />
          <span className="skeleton-block skeleton-title" />
        </div>
        <span className="skeleton-block skeleton-icon" />
      </div>
      <div className="skeleton-chip-row">
        <span className="skeleton-block skeleton-chip" />
        <span className="skeleton-block skeleton-chip skeleton-chip-sm" />
      </div>
      <div className="compact-node-vitals">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="skeleton-metric-item">
            <div className="skeleton-metric-head">
              <span className="skeleton-block skeleton-label" />
              <span className="skeleton-block skeleton-value" />
            </div>
            <span className="skeleton-block skeleton-bar-sm" />
          </div>
        ))}
      </div>
      <div className="skeleton-info-strip">
        <span className="skeleton-block skeleton-info-tile" />
        <span className="skeleton-block skeleton-info-tile" />
      </div>
      <div className="skeleton-quota">
        <div className="skeleton-metric-head">
          <span className="skeleton-block skeleton-label-wide" />
          <span className="skeleton-block skeleton-value" />
        </div>
        <span className="skeleton-block skeleton-bar-sm" />
      </div>
      <div className="skeleton-two-col">
        <span className="skeleton-block skeleton-chart-sm" />
        <span className="skeleton-block skeleton-chart-sm" />
      </div>
    </article>
  );
});

export const MiniNodeCardSkeleton = memo(function MiniNodeCardSkeleton() {
  return (
    <article
      className="mini-node-card node-card-skeleton is-mini"
      aria-busy="true"
      aria-label="加载节点中"
    >
      <div className="skeleton-header">
        <div className="skeleton-title-row">
          <span className="skeleton-block skeleton-flag" />
          <span className="skeleton-block skeleton-title" />
        </div>
        <span className="skeleton-block skeleton-icon-sm" />
      </div>
      <div className="mini-node-vitals">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="skeleton-metric-item">
            <div className="skeleton-metric-head">
              <span className="skeleton-block skeleton-label-xs" />
              <span className="skeleton-block skeleton-value-xs" />
            </div>
            <span className="skeleton-block skeleton-bar-xs" />
          </div>
        ))}
      </div>
      <div className="skeleton-two-col">
        <span className="skeleton-block skeleton-flow-col" />
        <span className="skeleton-block skeleton-flow-col" />
      </div>
      <div className="skeleton-two-col">
        <span className="skeleton-block skeleton-chart-xs" />
        <span className="skeleton-block skeleton-chart-xs" />
      </div>
    </article>
  );
});

export const NodeListRowSkeleton = memo(function NodeListRowSkeleton() {
  return (
    <div
      className="node-list-row is-loading node-list-row-skeleton"
      aria-busy="true"
      aria-label="加载节点中"
    >
      <div className="node-list-cell node-list-node">
        <div className="skeleton-list-node">
          <span className="skeleton-block skeleton-flag" />
          <span className="skeleton-block skeleton-title" />
        </div>
      </div>
      <div className="node-list-cell col-os">
        <span className="skeleton-block skeleton-list-os" />
      </div>
      <div className="node-list-cell col-metric">
        <span className="skeleton-block skeleton-list-gauge" />
      </div>
      <div className="node-list-cell col-metric">
        <span className="skeleton-block skeleton-list-gauge" />
      </div>
      <div className="node-list-cell col-metric">
        <span className="skeleton-block skeleton-list-gauge" />
      </div>
      <div className="node-list-cell col-load">
        <span className="skeleton-block skeleton-list-gauge" />
      </div>
      <div className="node-list-cell col-live">
        <span className="skeleton-block skeleton-list-stack" />
      </div>
      <div className="node-list-cell col-traffic">
        <span className="skeleton-block skeleton-list-stack" />
      </div>
      <div className="node-list-cell col-net">
        <span className="skeleton-block skeleton-list-net" />
      </div>
      <div className="node-list-cell col-life">
        <span className="skeleton-block skeleton-list-stack" />
      </div>
    </div>
  );
});
