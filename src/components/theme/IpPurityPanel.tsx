import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, KeyRound, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { InstancePanel } from "@/components/instance/InstancePanel";
import { IpPurityBadge } from "@/components/node/IpPurityPopover";
import { Flag } from "@/components/ui/Flag";
import { useNodeOnlineSummaries } from "@/hooks/useNode";
import { saveLatestThemeSettingsPatch, usePublicConfig } from "@/hooks/usePublicConfig";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useKomariExecAvailability } from "@/hooks/useKomariExecAvailability";
import { getAdminClients } from "@/services/api";
import {
  clearLegacyIpPurityApiKeys,
  IpPurityProbeTwoFactorError,
  runNativeIpPurityProbe,
  type IpPurityApiKeys,
  type IpPurityProbeReport,
} from "@/services/ipPurityProbe";
import { isWindowsNodeOs } from "@/services/routeProbe";
import { getCountryCodeFromRegion } from "@/utils/geo";
import { mergeIpPurityResults } from "@/utils/ipPurity";
import { normalizeThemeSettings } from "@/utils/themeSettings";

const UPDATED_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatUpdatedAt(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "尚未检测";
  return UPDATED_FORMATTER.format(timestamp);
}

function describeError(error: unknown): string {
  if (error instanceof IpPurityProbeTwoFactorError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "IP 纯净度检测失败";
}

function summarizeReport(report: IpPurityProbeReport): string {
  let updated = 0;
  let noCurl = 0;
  let noIp = 0;
  let timeout = 0;
  let failed = 0;
  for (const outcome of report.outcomes) {
    if (outcome.status === "updated") updated += 1;
    else if (outcome.status === "no-curl") noCurl += 1;
    else if (outcome.status === "no-ip") noIp += 1;
    else if (outcome.status === "timeout") timeout += 1;
    else failed += 1;
  }
  const parts: string[] = [];
  if (updated) parts.push(`${updated} 台已更新`);
  if (noCurl) parts.push(`${noCurl} 台未安装 curl`);
  if (noIp) parts.push(`${noIp} 台未获取到公网 IP`);
  if (timeout) parts.push(`${timeout} 台超时或离线`);
  if (failed) parts.push(`${failed} 台风控接口不可达`);
  return parts.join("，") || "本轮没有可用结果";
}

export function IpPurityPanel() {
  const config = usePublicConfig();
  const themeSettings = useThemeSettings();
  const queryClient = useQueryClient();
  const onlineSummaries = useNodeOnlineSummaries();

  const clientsQuery = useQuery({
    queryKey: ["admin", "clients"],
    queryFn: ({ signal }) => getAdminClients({ signal }),
    staleTime: 30_000,
    retry: false,
  });

  const [probing, setProbing] = useState(false);
  const [probingUuid, setProbingUuid] = useState<string | null>(null);
  const [probeProgress, setProbeProgress] = useState<{ finished: number; total: number } | null>(
    null,
  );
  const [includeMainland, setIncludeMainland] = useState(false);
  const [keysExpanded, setKeysExpanded] = useState(false);
  // 凭据只保存在当前页面内存中，刷新/离开页面即清空，不写入 localStorage。
  const [apiKeys, setApiKeys] = useState<IpPurityApiKeys>({});
  useEffect(() => {
    clearLegacyIpPurityApiKeys();
  }, []);
  const [nodesExpanded, setNodesExpanded] = useState(false);
  const [nodeSearch, setNodeSearch] = useState("");
  const [needTwoFactor, setNeedTwoFactor] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [lastRequestedUuids, setLastRequestedUuids] = useState<string[] | undefined>(undefined);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingOption, setSavingOption] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const onlineByUuid = useMemo(
    () => new Map(onlineSummaries.map((item) => [item.uuid, item.online])),
    [onlineSummaries],
  );

  const clients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);
  const execAvailability = useKomariExecAvailability();
  const eligibleClients = useMemo(
    () =>
      clients.filter((client) => {
        if (!includeMainland && getCountryCodeFromRegion(client.region) === "CN") return false;
        if (isWindowsNodeOs(typeof client.os === "string" ? client.os : undefined)) return false;
        if (onlineByUuid.get(client.uuid) === false) return false;
        if (execAvailability.disabledClients[client.uuid]) return false;
        return true;
      }),
    [clients, includeMainland, onlineByUuid, execAvailability.disabledClients],
  );

  const filteredClients = useMemo(() => {
    const keyword = nodeSearch.trim().toLowerCase();
    if (!keyword) return clients;
    return clients.filter((client) => {
      const name = client.name?.toLowerCase() ?? "";
      const region = client.region?.toLowerCase() ?? "";
      return (
        name.includes(keyword) ||
        region.includes(keyword) ||
        client.uuid.toLowerCase().includes(keyword)
      );
    });
  }, [clients, nodeSearch]);

  const savedNodeCount = useMemo(
    () => Object.keys(themeSettings.ipPurityResults).length,
    [themeSettings.ipPurityResults],
  );

  const persistPatch = useCallback(
    async (
      buildPatch: (current: Record<string, unknown>) => Record<string, unknown>,
    ) => {
      setSavingOption(true);
      setError(null);
      try {
        await saveLatestThemeSettingsPatch(queryClient, config.data, buildPatch);
      } catch (err) {
        setError(describeError(err));
      } finally {
        setSavingOption(false);
      }
    },
    [config.data, queryClient],
  );

  const configuredKeyCount = useMemo(
    () => Object.values(apiKeys).filter((val) => Boolean(val?.trim())).length,
    [apiKeys],
  );

  const updateApiKeyField = useCallback(
    (field: keyof IpPurityApiKeys, value: string) => {
      setApiKeys((prev) => ({ ...prev, [field]: value }));
    },
    [],
  );

  const handleProbe = useCallback(
    async (targetUuids?: string[]) => {
      if (probing) return;
      const uuids =
        targetUuids && targetUuids.length > 0
          ? targetUuids
          : eligibleClients.map((client) => client.uuid);

      if (uuids.length === 0) {
        setError("没有可检测的在线 Linux 节点（离线与 Windows 节点会自动跳过）");
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setProbing(true);
      setProbingUuid(uuids.length === 1 ? uuids[0] : null);
      setProbeProgress({ finished: 0, total: uuids.length });
      setLastRequestedUuids(targetUuids);
      setError(null);
      setStatusMessage(null);

      try {
        const report = await runNativeIpPurityProbe({
          clients: uuids,
          apiKeys,
          twoFactorCode: twoFactorCode.trim() || undefined,
          signal: controller.signal,
          onProgress: (finished, total) => setProbeProgress({ finished, total }),
        });

        setNeedTwoFactor(false);
        if (Object.keys(report.updatedResults).length > 0) {
          await persistPatch((current) => ({
            ipPurityResults: mergeIpPurityResults(
              normalizeThemeSettings(current).ipPurityResults,
              report.updatedResults,
            ),
            ipPurityProbeLastRunAt: report.measuredAt,
          }));
          setStatusMessage(`检测完成：${summarizeReport(report)}`);
        } else if (report.outcomes.length === 1 && report.outcomes[0]?.error) {
          setError(report.outcomes[0].error);
        } else {
          setStatusMessage(`检测完成：${summarizeReport(report)}`);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof IpPurityProbeTwoFactorError) {
          setNeedTwoFactor(true);
        }
        setError(describeError(err));
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setProbing(false);
        setProbingUuid(null);
        setProbeProgress(null);
      }
    },
    [apiKeys, eligibleClients, persistPatch, probing, twoFactorCode],
  );

  const handleClearNode = useCallback(
    async (uuid: string) => {
      await persistPatch((current) => {
        const next = { ...normalizeThemeSettings(current).ipPurityResults };
        delete next[uuid];
        return { ipPurityResults: next };
      });
    },
    [persistPatch],
  );

  const handleClearAll = useCallback(async () => {
    await persistPatch(() => ({
      ipPurityResults: {},
      ipPurityProbeLastRunAt: 0,
    }));
    setStatusMessage("已清空全部 IP 纯净度记录");
  }, [persistPatch]);

  return (
    <InstancePanel
      kicker={
        <>
          <span className="instance-panel-kicker-num">13</span>纯净度
        </>
      }
      title="IP 纯净度评分 & 多库类型（IPv4 + IPv6）"
      description="参考 ip.net.coffee / ipsuper.com / IP.Check.Place 多库标准，默认免 Key 并发检测 Scamalytics、IPQuery、IPinfo、IP2Location、ipapi、ProxyCheck、ip.guide 与 12 家主流 DNSBL 实时黑名单（可按需填写免费 Key 解锁 AbuseIPDB、ipregistry 与完整版 ipapi）；不保存真实公网 IP。"
      aside={<ShieldCheck size={16} />}
    >
      <div className="flex flex-col gap-4">
        <div className="surface-inset flex flex-col gap-3 px-4 py-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-[var(--text-secondary)]">
            <span>
              已记录节点：
              {clients.length > 0
                ? `${savedNodeCount} / ${clients.length} 台`
                : `${savedNodeCount} 台`}
            </span>
            <span>上次检测：{formatUpdatedAt(themeSettings.ipPurityProbeLastRunAt)}</span>
            <span>可检测节点：{eligibleClients.length} 台</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={probing || eligibleClients.length === 0}
              onClick={() => void handleProbe()}
              className="theme-manage-button is-primary is-compact"
            >
              <RefreshCw size={13} className={probing && !probingUuid ? "animate-spin" : ""} />
              <span>
                {probing && !probingUuid && probeProgress
                  ? `检测中 ${probeProgress.finished}/${probeProgress.total}…`
                  : eligibleClients.length > 0
                    ? `一键检测纯净度（${eligibleClients.length} 台）`
                    : "暂无可检测节点"}
              </span>
            </button>

            {savedNodeCount > 0 && (
              <button
                type="button"
                disabled={probing || savingOption}
                onClick={() => void handleClearAll()}
                className="theme-manage-button is-compact"
              >
                <Trash2 size={12} />
                <span>清空全部</span>
              </button>
            )}

            <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={themeSettings.enableIpPurityBadges}
                disabled={savingOption}
                onChange={(event) => {
                  void persistPatch(() => ({ enableIpPurityBadges: event.target.checked }));
                }}
                className="h-4 w-4 accent-[var(--accent-500)]"
              />
              在节点卡片上显示纯净度评分
            </label>

            <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={includeMainland}
                disabled={probing}
                onChange={(event) => setIncludeMainland(event.target.checked)}
                className="h-4 w-4 accent-[var(--accent-500)]"
              />
              检测时包含中国大陆节点
            </label>
          </div>

        {needTwoFactor && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] px-3 py-2.5 text-[12px]">
            <span className="text-[var(--text-secondary)]">2FA 动态验证码：</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={8}
              placeholder="输入 6 位验证码"
              value={twoFactorCode}
              onChange={(event) => setTwoFactorCode(event.target.value)}
              className="surface-inset w-36 px-2.5 py-1 text-[12px] outline-none"
            />
            <button
              type="button"
              disabled={probing || !twoFactorCode.trim()}
              onClick={() => void handleProbe(lastRequestedUuids)}
              className="theme-manage-button is-compact"
            >
              验证并检测
            </button>
          </div>
        )}

        {error && (
          <div className="text-[12px] text-[var(--status-error)]" role="alert">
            {error}
          </div>
        )}

        {statusMessage && (
          <div className="text-[12px] text-[var(--text-secondary)]" role="status">
            {statusMessage}
          </div>
        )}

        <div className="border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            aria-expanded={keysExpanded}
            onClick={() => setKeysExpanded((value) => !value)}
            className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {keysExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <KeyRound size={12} />
            <span>
              可选 API Key 增强（AbuseIPDB / ipregistry / ipapi / IP2Location / IPinfo
              {configuredKeyCount > 0 ? ` · 已配 ${configuredKeyCount} 项` : " · 不填亦可免 Key 测多源连续分"}
              ）
            </span>
          </button>

          {keysExpanded && (
            <div className="mt-3 flex flex-col gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] p-3">
              <p className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                以下 Key 均为可选免费额度增强，<strong>仅保存在当前页面内存中</strong>
                （刷新即清空，不写入主题设置或 localStorage）。点击检测时 Key
                会随远程探测命令下发到所选节点，请使用可撤销、限额的专用 Key。
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
                  <span>AbuseIPDB API Key（免费 1,000 次/天，全球滥用分）</span>
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="留空则跳过 AbuseIPDB"
                    value={apiKeys.abuseIpdbKey ?? ""}
                    onChange={(event) => updateApiKeyField("abuseIpdbKey", event.target.value)}
                    className="surface-inset px-2.5 py-1.5 text-[12px] outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
                  <span>ipregistry API Key（注册送 10 万次，公司/使用类型）</span>
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="留空则跳过 ipregistry"
                    value={apiKeys.ipregistryKey ?? ""}
                    onChange={(event) => updateApiKeyField("ipregistryKey", event.target.value)}
                    className="surface-inset px-2.5 py-1.5 text-[12px] outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
                  <span>IP2Location.io API Key（可选，免费 5 万次/月）</span>
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="留空仍走免 Key 基础库"
                    value={apiKeys.ip2locationKey ?? ""}
                    onChange={(event) => updateApiKeyField("ip2locationKey", event.target.value)}
                    className="surface-inset px-2.5 py-1.5 text-[12px] outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
                  <span>IPinfo Token（可选，免费 5 万次/月）</span>
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="留空仍走免 Key 基础库"
                    value={apiKeys.ipinfoToken ?? ""}
                    onChange={(event) => updateApiKeyField("ipinfoToken", event.target.value)}
                    className="surface-inset px-2.5 py-1.5 text-[12px] outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)] sm:col-span-2">
                  <span>ipapi.is API Key（可选，免费 1,000 次/天，解锁网段滥用率与详细安全字段）</span>
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="留空仍走免 Key 基础档"
                    value={apiKeys.ipapiKey ?? ""}
                    onChange={(event) => updateApiKeyField("ipapiKey", event.target.value)}
                    className="surface-inset px-2.5 py-1.5 text-[12px] outline-none"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            aria-expanded={nodesExpanded}
            onClick={() => setNodesExpanded((value) => !value)}
            className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {nodesExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            按节点手动检测 / 查看评分（{clients.length} 台节点）
          </button>

          {nodesExpanded && (
            <div className="mt-3 flex flex-col gap-2.5">
              {clients.length > 6 && (
                <input
                  type="search"
                  value={nodeSearch}
                  onChange={(event) => setNodeSearch(event.target.value)}
                  placeholder="按节点名称、地区或 UUID 筛选…"
                  className="surface-inset w-full max-w-xs px-3 py-1.5 text-[12px] outline-none"
                />
              )}
              {filteredClients.length === 0 ? (
                <div className="text-[12px] text-[var(--text-tertiary)]">没有匹配的节点。</div>
              ) : (
                <div className="flex max-h-[360px] flex-col gap-2 overflow-y-auto pr-1">
                  {filteredClients.map((client) => {
                    const stored = themeSettings.ipPurityResults[client.uuid];
                    const isWin = isWindowsNodeOs(
                      typeof client.os === "string" ? client.os : undefined,
                    );
                    const isOffline = onlineByUuid.get(client.uuid) === false;
                    const disabled = probing || isWin || isOffline;
                    const isThisProbing = probingUuid === client.uuid;

                    return (
                      <div
                        key={client.uuid}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] px-3 py-2"
                      >
                        <div className="flex min-w-[180px] flex-1 flex-wrap items-center gap-2">
                          <Flag region={client.region} size={14} />
                          <span
                            className="max-w-[170px] truncate text-[12px] font-medium text-[var(--text-primary)]"
                            title={client.name}
                          >
                            {client.name}
                          </span>
                          {isOffline && (
                            <span className="text-[10px] text-[var(--status-error)]">离线</span>
                          )}
                          {isWin && (
                            <span className="text-[10px] text-[var(--text-tertiary)]">
                              Windows 不支持 sh
                            </span>
                          )}
                          {stored?.v4 || stored?.v6 ? (
                            <span className="inline-flex items-center gap-1.5">
                              {stored.v4 && <IpPurityBadge entry={stored.v4} compact />}
                              {stored.v6 && <IpPurityBadge entry={stored.v6} compact />}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[var(--text-tertiary)]">未检测</span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => void handleProbe([client.uuid])}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45"
                          >
                            <RefreshCw
                              size={11}
                              className={isThisProbing ? "animate-spin" : ""}
                            />
                            <span>{isThisProbing ? "检测中…" : "检测"}</span>
                          </button>

                          {(stored?.v4 || stored?.v6) && (
                            <button
                              type="button"
                              disabled={probing || savingOption}
                              onClick={() => void handleClearNode(client.uuid)}
                              title="清除该节点纯净度记录"
                              className="inline-flex items-center rounded-md border border-[var(--border-subtle)] p-1 text-[var(--text-tertiary)] hover:text-[var(--status-error)] disabled:opacity-45"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
        </div>
      </div>
    </InstancePanel>
  );
}
