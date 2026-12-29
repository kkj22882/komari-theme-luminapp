import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { ShieldAlert, ShieldCheck, ShieldHalf } from "lucide-react";
import { clsx } from "clsx";
import { useFineHover } from "@/hooks/useMediaQuery";
import {
  computeIpPurityScenarios,
  IP_PURITY_DATABASE_LABELS,
  ipPurityLevelLabel,
  ipPurityNativeLabel,
  ipPurityUsageLabel,
  ipPurityUsageShortLabel,
  resolveIpPurityLevel,
  type IpPurityDatabaseResult,
  type IpPurityEntry,
} from "@/utils/ipPurity";

const POPOVER_WIDTH = 328;
const POPOVER_GAP = 8;
const VIEWPORT_PADDING = 10;
const HOVER_CLOSE_DELAY_MS = 140;

const TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatMeasuredAt(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) return "时间未知";
  return TIME_FORMATTER.format(timestamp);
}

function formatAbuserRate(score: number | null | undefined, level?: string): string | null {
  if (score == null && !level) return null;
  const pct = score != null ? `${(score * 100).toFixed(2)}%` : "";
  if (pct && level) return `${pct} (${level})`;
  return pct || level || null;
}

function formatDatabaseType(db: IpPurityDatabaseResult): string {
  const usage = ipPurityUsageShortLabel(db.usageType);
  const company = ipPurityUsageShortLabel(db.companyType);
  if (usage !== "—" && company !== "—" && usage !== company) {
    return `${usage} / ${company}`;
  }
  return usage !== "—" ? usage : company;
}

function databaseRiskTone(db: IpPurityDatabaseResult): "clean" | "warn" | "danger" {
  const label = (db.riskLabel ?? "").toLowerCase();
  if (label.includes("机房标记")) {
    return "warn";
  }
  if (label.includes("基础档")) {
    return "clean";
  }
  if (
    label.includes("tor") ||
    label.includes("黑名单") ||
    label.includes("高危") ||
    label.includes("滥用") ||
    label.includes("very high")
  ) {
    return "danger";
  }
  if (db.id === "scamalytics" && db.riskScore != null) {
    if (db.riskScore >= 60) return "danger";
    if (db.riskScore >= 20) return "warn";
    return "clean";
  }
  if (
    label.includes("vpn") ||
    label.includes("proxy") ||
    label.includes("代理") ||
    label.includes("elevated") ||
    label.includes("high")
  ) {
    return "warn";
  }
  if (db.riskScore != null) {
    if (db.riskScore >= 50) return "danger";
    if (db.riskScore >= 25) return "warn";
  }
  return "clean";
}

export const IpPurityDetailCard = memo(function IpPurityDetailCard({
  entry,
}: {
  entry: IpPurityEntry;
}) {
  const scenarios = useMemo(() => computeIpPurityScenarios(entry), [entry]);
  const levelLabel = ipPurityLevelLabel(entry.level);
  const usageLabel = ipPurityUsageLabel(entry.usageType);
  const companyLabel =
    entry.companyType && entry.companyType !== entry.usageType
      ? ipPurityUsageLabel(entry.companyType)
      : null;
  const nativeLabel = ipPurityNativeLabel(entry.nativeType);
  const abuserText = formatAbuserRate(entry.abuserScore, entry.abuserLevel);

  const asnLine = [entry.asn, entry.org].filter(Boolean).join(" · ") || "未知归属";
  const locationParts = [entry.countryCode, entry.city].filter(Boolean).join(" · ");
  const registeredNote =
    entry.registeredCountryCode &&
    entry.countryCode &&
    entry.registeredCountryCode !== entry.countryCode
      ? `（注册地 ${entry.registeredCountryCode}）`
      : entry.registeredCountryCode && !entry.countryCode
        ? `注册地 ${entry.registeredCountryCode}`
        : "";
  const locationLine = (locationParts || "未知定位") + registeredNote;

  const riskMetrics = [
    entry.scamalyticsScore != null
      ? `Scamalytics ${entry.scamalyticsScore}${
          entry.scamalyticsRisk ? ` (${entry.scamalyticsRisk})` : ""
        }`
      : null,
    entry.abuseIpdbScore != null
      ? `AbuseIPDB ${entry.abuseIpdbScore}%${
          entry.abuseIpdbReports != null ? ` (${entry.abuseIpdbReports}举报)` : ""
        }`
      : null,
    entry.dnsblChecked != null && entry.dnsblChecked > 0
      ? entry.dnsblHits && entry.dnsblHits.length > 0
        ? `DNSBL ${entry.dnsblHits.length}/${entry.dnsblChecked} (${entry.dnsblHits.slice(0, 2).join("/")})`
        : `DNSBL 0/${entry.dnsblChecked} 纯净`
      : null,
    entry.externalBlacklists && entry.externalBlacklists.length > 0
      ? `外部黑名单 ${entry.externalBlacklists.join("/")}`
      : null,
    abuserText ? `网段滥用 ${abuserText}` : null,
    entry.proxyCheckRisk != null ? `ProxyCheck ${entry.proxyCheckRisk}` : null,
  ].filter(Boolean);

  const checks: Array<{ key: string; label: string; flagged: boolean; flaggedText: string }> = [
    { key: "dc", label: "机房 IDC", flagged: entry.signals.datacenter, flaggedText: "机房" },
    { key: "proxy", label: "代理 Proxy", flagged: entry.signals.proxy, flaggedText: "命中" },
    { key: "vpn", label: "VPN 出口", flagged: entry.signals.vpn, flaggedText: "命中" },
    { key: "tor", label: "Tor 节点", flagged: entry.signals.tor, flaggedText: "命中" },
    { key: "abuser", label: "滥用记录", flagged: entry.signals.abuser, flaggedText: "高危" },
    { key: "crawler", label: "爬虫 / Bot", flagged: entry.signals.crawler, flaggedText: "命中" },
  ];

  const ShieldIcon =
    entry.level === "excellent"
      ? ShieldCheck
      : entry.level === "poor"
        ? ShieldAlert
        : ShieldHalf;

  return (
    <div className="ip-purity-card" data-level={entry.level}>
      <div className="ip-purity-card-head">
        <div className={clsx("ip-purity-score-ring", `is-${entry.level}`)}>
          <strong className="tabular">{entry.score}</strong>
          <span>/100</span>
        </div>
        <div className="ip-purity-head-meta">
          <div className="ip-purity-head-title">
            <ShieldIcon size={13} strokeWidth={2.2} />
            <span>IPv{entry.family} 纯净度</span>
            <em className={clsx("ip-purity-level-pill", `is-${entry.level}`)}>
              {levelLabel}
            </em>
          </div>
          <div className="ip-purity-head-tags">
            <span className={clsx("ip-purity-attr-tag", `is-native-${entry.nativeType}`)}>
              {nativeLabel}
            </span>
            <span className={clsx("ip-purity-attr-tag", `is-usage-${entry.usageType}`)}>
              {usageLabel}
            </span>
            {companyLabel && (
              <span className={clsx("ip-purity-attr-tag", `is-usage-${entry.companyType}`)}>
                公司：{companyLabel}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="ip-purity-meta-rows">
        <div className="ip-purity-meta-row">
          <span>归属 ASN</span>
          <strong title={asnLine}>{asnLine}</strong>
        </div>
        <div className="ip-purity-meta-row">
          <span>定位信息</span>
          <strong title={locationLine}>{locationLine}</strong>
        </div>
        {riskMetrics.length > 0 && (
          <div className="ip-purity-meta-row">
            <span>风控指标</span>
            <strong className="tabular" title={riskMetrics.join(" · ")}>
              {riskMetrics.join(" · ")}
            </strong>
          </div>
        )}
      </div>

      {entry.databases.length > 0 && (
        <div className="ip-purity-db-table" aria-label="多数据库 IP 类型与风控对照">
          <div className="ip-purity-db-head">
            <span>数据库</span>
            <span>IP 类型</span>
            <span>风控状态</span>
            <span>地区</span>
          </div>
          <div className="ip-purity-db-rows">
            {entry.databases.map((db) => {
              const typeText = formatDatabaseType(db);
              const tone = databaseRiskTone(db);
              const typeTone = db.usageType ?? db.companyType ?? "unknown";
              return (
                <div key={db.id} className="ip-purity-db-row">
                  <span className="ip-purity-db-name">
                    {IP_PURITY_DATABASE_LABELS[db.id]}
                  </span>
                  <span className={clsx("ip-purity-db-type", `is-usage-${typeTone}`)}>
                    {typeText}
                  </span>
                  <span className={clsx("ip-purity-db-risk tabular", `is-${tone}`)}>
                    {db.riskLabel || "正常"}
                  </span>
                  <span className="ip-purity-db-region">{db.countryCode || "—"}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="ip-purity-checks" aria-label="风控因子体检">
        {checks.map((item) => (
          <div
            key={item.key}
            className={clsx("ip-purity-check", item.flagged ? "is-flagged" : "is-clean")}
          >
            <span className="ip-purity-check-dot" aria-hidden />
            <span className="ip-purity-check-label">{item.label}</span>
            <strong className="ip-purity-check-state">
              {item.flagged ? item.flaggedText : "正常"}
            </strong>
          </div>
        ))}
      </div>

      <div className="ip-purity-deductions">
        {entry.deductions.length === 0 ? (
          <div className="ip-purity-deduction-clean">未检出风险污染项，IP 纯净度满分</div>
        ) : (
          <div className="ip-purity-deduction-list">
            {entry.deductions.slice(0, 6).map((item, idx) => (
              <span key={`${item.label}-${idx}`} className="ip-purity-deduction-chip">
                {item.label}
                <b className="tabular">-{item.points}</b>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="ip-purity-scenarios" aria-label="业务场景适配度">
        {[
          { label: "AI 服务", score: scenarios.ai },
          { label: "流媒体", score: scenarios.streaming },
          { label: "社媒跨境", score: scenarios.social },
        ].map((item) => {
          const level = resolveIpPurityLevel(item.score);
          return (
            <div key={item.label} className="ip-purity-scenario">
              <span>{item.label}</span>
              <strong className={clsx("tabular", `is-${level}`)}>{item.score}</strong>
            </div>
          );
        })}
      </div>

      <div className="ip-purity-card-foot">
        <span>
          {entry.sources.length > 0
            ? `已核验 ${entry.sources.length} 库：${entry.sources.join(" · ")}`
            : "多源评估"}
        </span>
        <span className="tabular">{formatMeasuredAt(entry.measuredAt)}</span>
      </div>
    </div>
  );
});

/**
 * 卡片上的 V4 / V6 纯净度评分药丸 + Portal 毛玻璃悬停详情卡。
 * 桌面端鼠标悬停即显，移动端/触屏支持轻点展开与点击外部关闭。
 */
export const IpPurityBadge = memo(function IpPurityBadge({
  entry,
  compact = false,
  mini = false,
}: {
  entry: IpPurityEntry;
  compact?: boolean;
  mini?: boolean;
}) {
  const fineHover = useFineHover();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const keyboardOpenedRef = useRef(false);
  const suppressFocusOpenRef = useRef(false);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(
    null,
  );
  const open = hovered || pinned;
  const popoverId = useId();

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setHovered(false);
    }, HOVER_CLOSE_DELAY_MS);
  }, [cancelClose]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const maxHeight = Math.max(160, window.innerHeight - VIEWPORT_PADDING * 2);
    const popoverHeight = Math.min(popoverRef.current?.offsetHeight ?? 360, maxHeight);
    const width = Math.max(240, Math.min(POPOVER_WIDTH, window.innerWidth - VIEWPORT_PADDING * 2));

    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(
      VIEWPORT_PADDING,
      Math.min(left, window.innerWidth - width - VIEWPORT_PADDING),
    );

    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PADDING;
    const spaceAbove = rect.top - VIEWPORT_PADDING;
    const top =
      spaceBelow >= popoverHeight + POPOVER_GAP || spaceBelow >= spaceAbove
        ? Math.max(
            VIEWPORT_PADDING,
            Math.min(rect.bottom + POPOVER_GAP, window.innerHeight - popoverHeight - VIEWPORT_PADDING),
          )
        : Math.max(VIEWPORT_PADDING, rect.top - popoverHeight - POPOVER_GAP);

    setPosition({ top, left, width });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleReposition = () => updatePosition();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const restoreFocus =
          keyboardOpenedRef.current ||
          (document.activeElement != null &&
            popoverRef.current?.contains(document.activeElement));
        setHovered(false);
        setPinned(false);
        keyboardOpenedRef.current = false;
        if (restoreFocus) {
          suppressFocusOpenRef.current = true;
          triggerRef.current?.focus();
          window.setTimeout(() => {
            suppressFocusOpenRef.current = false;
          }, 0);
        }
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        setHovered(false);
        setPinned(false);
      }
    };
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open, updatePosition]);

  useEffect(
    () => () => {
      cancelClose();
    },
    [cancelClose],
  );

  const handleClick = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    cancelClose();
    setPinned((current) => !current);
  }, [cancelClose]);

  const familyLabel = entry.family === 4 ? "V4" : "V6";
  const ariaLabel = `IPv${entry.family} 纯净度 ${entry.score} 分（${ipPurityLevelLabel(entry.level)}），${ipPurityNativeLabel(entry.nativeType)}，${ipPurityUsageLabel(entry.usageType)}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={clsx(
          "ip-stack-badge ip-purity-badge",
          `is-${entry.level}`,
          compact && "is-compact",
          mini && "is-mini",
          open && "is-open",
        )}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={handleClick}
        onMouseEnter={() => {
          if (!fineHover) return;
          cancelClose();
          setHovered(true);
        }}
        onMouseLeave={() => {
          if (!fineHover) return;
          scheduleClose();
        }}
        onFocus={(event) => {
          if (suppressFocusOpenRef.current) {
            suppressFocusOpenRef.current = false;
            return;
          }
          if (!event.currentTarget.matches(":focus-visible")) return;
          cancelClose();
          setHovered(true);
          keyboardOpenedRef.current = true;
          window.requestAnimationFrame(() => {
            popoverRef.current?.focus({ preventScroll: true });
          });
        }}
        onBlur={() => {
          scheduleClose();
        }}
      >
        <span className="ip-purity-badge-family">{familyLabel}</span>
        <strong className="ip-purity-badge-score tabular">{entry.score}</strong>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id={popoverId}
            ref={popoverRef}
            className="ip-purity-popover"
            role="dialog"
            aria-label={`IPv${entry.family} 纯净度详情`}
            tabIndex={-1}
            style={{
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
              width: position?.width ?? POPOVER_WIDTH,
              visibility: position ? "visible" : "hidden",
            }}
            onClick={(event) => {
              event.stopPropagation();
            }}
            onMouseEnter={() => {
              if (!fineHover) return;
              cancelClose();
              setHovered(true);
            }}
            onMouseLeave={() => {
              if (!fineHover) return;
              scheduleClose();
            }}
            onFocus={() => {
              cancelClose();
              setHovered(true);
            }}
            onBlur={(event) => {
              const nextTarget = event.relatedTarget as Node | null;
              if (
                nextTarget &&
                (popoverRef.current?.contains(nextTarget) ||
                  triggerRef.current?.contains(nextTarget))
              ) {
                return;
              }
              keyboardOpenedRef.current = false;
              setHovered(false);
              setPinned(false);
            }}
          >
            <IpPurityDetailCard entry={entry} />
          </div>,
          document.body,
        )}
    </>
  );
});
