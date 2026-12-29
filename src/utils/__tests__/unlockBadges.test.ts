import { describe, expect, it } from "vitest";
import {
  buildUnlockBadges,
  DEFAULT_UNLOCK_PLATFORMS,
  formatUnlockBadgeTitle,
  isUnlockTag,
  normalizeUnlockPlatforms,
  parseUnlockTag,
  resolveNodeUnlockState,
  serializeUnlockRecord,
  summarizeUnlockedPlatforms,
} from "@/utils/unlockBadges";
import type { UnlockServiceStatus } from "@/services/unlockTest";

function service(
  id: string,
  name: string,
  unlocked = true,
  region = "US",
): UnlockServiceStatus {
  return { id, name, displayName: name, region, unlocked };
}

describe("unlock badges and compact tag codec", () => {
  it("renders the 6 core short pill labels in YT / NF / D+ / GPT / TT / PV order with unlocked and blocked statuses", () => {
    const badges = buildUnlockBadges([
      service("primevideo", "Prime Video", true, "US"),
      service("tiktok", "TikTok", true, "JP"),
      service("chatgpt", "ChatGPT", false, "HK"),
      service("disney", "Disney+", true, "SG"),
      service("netflix", "Netflix", true, "JP"),
      service("youtube", "YouTube Premium", true, "US"),
      service("claude", "Claude", true, "US"),
      service("spotify", "Spotify", true, "US"),
    ]);

    expect(badges.map((badge) => [badge.label, badge.status])).toEqual([
      ["YT", "unlocked"],
      ["NF", "unlocked"],
      ["D+", "unlocked"],
      ["GPT", "blocked"],
      ["TT", "unlocked"],
      ["PV", "unlocked"],
    ]);
  });

  it("marks missing platforms in the selected whitelist as blocked when the node has unlock data", () => {
    const badges = buildUnlockBadges([
      service("youtube", "YouTube", true, "US"),
      service("netflix", "Netflix", true, "JP"),
    ]);

    expect(badges.map((badge) => [badge.label, badge.status])).toEqual([
      ["YT", "unlocked"],
      ["NF", "unlocked"],
      ["D+", "blocked"],
      ["GPT", "blocked"],
      ["TT", "blocked"],
      ["PV", "blocked"],
    ]);

    expect(buildUnlockBadges([])).toEqual([]);
    expect(buildUnlockBadges(null)).toEqual([]);
  });

  it("supports custom platform selection including extended platforms", () => {
    const badges = buildUnlockBadges(
      [
        service("youtube", "YouTube", true, "US"),
        service("claude", "Anthropic Claude", true, "US"),
        service("gemini", "Google Gemini", false, "HK"),
        service("spotify", "Spotify", true, "SG"),
      ],
      { platforms: ["yt", "cl", "gm", "sp"] },
    );

    expect(badges.map((badge) => [badge.label, badge.status])).toEqual([
      ["YT", "unlocked"],
      ["CL", "unlocked"],
      ["GM", "blocked"],
      ["SP", "unlocked"],
    ]);
  });

  it("matches naming variants and deduplicates multi-region duplicates", () => {
    const badges = buildUnlockBadges(
      [
        service("amazon-prime-video", "Amazon Prime Video", true, "US"),
        service("openai", "OpenAI", true, "US"),
        service("netflix", "Netflix", false, "US"),
        service("netflix", "Netflix", true, "JP"),
      ],
      { platforms: ["nf", "gpt", "pv"] },
    );

    expect(badges.map((badge) => [badge.label, badge.status])).toEqual([
      ["NF", "unlocked"],
      ["GPT", "unlocked"],
      ["PV", "unlocked"],
    ]);
    expect(badges[0].region).toBe("JP");
  });

  it("parses and serializes compact unlock tags with regions, blocked entries, and timestamps", () => {
    expect(isUnlockTag("unlock:yt=US,nf=JP")).toBe(true);
    expect(isUnlockTag("普通标签")).toBe(false);

    const parsed = parseUnlockTag(
      "高带宽; unlock:yt=US,nf=JP,d+=SG,!gpt,tt=US,pv=US@1764050000; 生产",
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.measuredAt).toBe(1764050000 * 1000);
    expect(parsed?.entries.map((entry) => [entry.id, entry.status, entry.region])).toEqual([
      ["yt", "unlocked", "US"],
      ["nf", "unlocked", "JP"],
      ["dp", "unlocked", "SG"],
      ["gpt", "blocked", ""],
      ["tt", "unlocked", "US"],
      ["pv", "unlocked", "US"],
    ]);

    const encoded = serializeUnlockRecord(parsed!.entries, 1764050000 * 1000);
    expect(encoded).toBe("unlock:yt=US,nf=JP,dp=SG,!gpt,tt=US,pv=US@1764050000");
  });

  it("resolves node unlock state in stored > tag > plugin priority order", () => {
    const storedFirst = resolveNodeUnlockState({
      storedTag: "unlock:yt=JP,nf=JP@1764050000",
      nodeTags: "unlock:dp=US",
      pluginServices: [service("chatgpt", "ChatGPT", true, "US")],
    });
    expect(storedFirst?.source).toBe("stored");
    expect(storedFirst?.entries.map((entry) => entry.label)).toEqual(["YT", "NF"]);

    const tagSecond = resolveNodeUnlockState({
      nodeTags: "高带宽; unlock:yt,nf,d+",
      pluginServices: [service("chatgpt", "ChatGPT", true, "US")],
    });
    expect(tagSecond?.source).toBe("tag");
    expect(tagSecond?.entries.map((entry) => entry.label)).toEqual(["YT", "NF", "D+"]);

    const pluginFallback = resolveNodeUnlockState({
      nodeTags: "普通标签",
      pluginServices: [service("chatgpt", "ChatGPT", true, "US")],
      pluginUpdatedAt: "2026-11-25T08:00:00Z",
    });
    expect(pluginFallback?.source).toBe("plugin");
    expect(pluginFallback?.entries.map((entry) => entry.label)).toEqual(["GPT"]);
    expect(pluginFallback?.measuredAt).toBe(Date.parse("2026-11-25T08:00:00Z"));
  });

  it("normalizes platform whitelists and formats unlocked/blocked tooltips and summaries", () => {
    expect(normalizeUnlockPlatforms(["d+", "openai", "yt", "invalid"])).toEqual([
      "yt",
      "dp",
      "gpt",
    ]);
    expect(normalizeUnlockPlatforms([])).toEqual([...DEFAULT_UNLOCK_PLATFORMS]);

    const badges = buildUnlockBadges(
      [
        service("netflix", "Netflix", true, "JP"),
        service("chatgpt", "ChatGPT", false, "HK"),
      ],
      { platforms: ["nf", "gpt"] },
    );
    expect(formatUnlockBadgeTitle(badges[0])).toBe("Netflix（JP） 已解锁");
    expect(formatUnlockBadgeTitle(badges[1])).toBe("ChatGPT（HK） 未解锁");

    const summary = summarizeUnlockedPlatforms([
      parseUnlockTag("unlock:yt=US,nf=JP")!.entries,
      parseUnlockTag("unlock:yt=SG,!nf,gpt=SG")!.entries,
    ]);
    expect(summary.map((item) => [item.label, item.count])).toEqual([
      ["YT", 2],
      ["NF", 1],
      ["GPT", 1],
    ]);
  });

  it("parses and builds dual-stack IPv4 / IPv6 unlock badges with partial stack status and tooltips", () => {
    const parsed = parseUnlockTag(
      "unlock:v4:!yt=CN,nf=US,!dp,gpt=US|v6:yt=US,!nf,!dp,gpt=US@1764050000",
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.v4?.find((item) => item.id === "yt")).toMatchObject({
      status: "blocked",
      region: "CN",
    });
    expect(parsed?.v6?.find((item) => item.id === "yt")).toMatchObject({
      status: "unlocked",
      region: "US",
    });

    const encoded = serializeUnlockRecord(
      { v4: parsed!.v4, v6: parsed!.v6 },
      1764050000 * 1000,
    );
    expect(encoded).toBe(
      "unlock:v4:!yt=CN,nf=US,!dp,gpt=US|v6:yt=US,!nf,!dp,gpt=US@1764050000",
    );

    const dualBadges = buildUnlockBadges(parsed!.entries, {
      platforms: ["yt", "nf", "dp", "gpt"],
      v4: parsed!.v4,
      v6: parsed!.v6,
      activeFamily: "all",
    });
    expect(dualBadges.map((b) => [b.id, b.status, b.stackStatus])).toEqual([
      ["yt", "unlocked", "v6-only"],
      ["nf", "unlocked", "v4-only"],
      ["dp", "blocked", "none"],
      ["gpt", "unlocked", "both"],
    ]);
    expect(formatUnlockBadgeTitle(dualBadges[0])).toBe(
      "YouTube\nIPv4：送中（CN，无 Premium）\nIPv6：已解锁（US）",
    );

    const v4Only = buildUnlockBadges(parsed!.entries, {
      platforms: ["yt", "nf"],
      v4: parsed!.v4,
      v6: parsed!.v6,
      activeFamily: 4,
    });
    expect(v4Only.map((b) => [b.id, b.status, b.region])).toEqual([
      ["yt", "blocked", "CN"],
      ["nf", "unlocked", "US"],
    ]);
  });

  it("supports Netflix originals (~nf=US) codec, dual-stack merging, and tooltips", () => {
    const parsed = parseUnlockTag(
      "unlock:v4:yt=US,~nf=US,!dp|v6:yt=US,~nf=US,!dp@1764050000",
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.v4?.find((item) => item.id === "nf")).toMatchObject({
      status: "originals",
      region: "US",
    });

    const encoded = serializeUnlockRecord(
      { v4: parsed!.v4, v6: parsed!.v6 },
      1764050000 * 1000,
    );
    expect(encoded).toBe("unlock:v4:yt=US,~nf=US,!dp|v6:yt=US,~nf=US,!dp@1764050000");

    const badges = buildUnlockBadges(parsed!.entries, {
      platforms: ["yt", "nf", "dp"],
      v4: parsed!.v4,
      v6: parsed!.v6,
      activeFamily: "all",
    });
    expect(badges.find((b) => b.id === "nf")).toMatchObject({
      status: "originals",
      region: "US",
      stackStatus: "both",
    });
    expect(formatUnlockBadgeTitle(badges.find((b) => b.id === "nf")!)).toBe(
      "Netflix\nIPv4：仅自制（US）\nIPv6：仅自制（US）",
    );

    const singleStack = parseUnlockTag("unlock:~nf=JP@1764050000")!;
    const singleBadges = buildUnlockBadges(singleStack.entries, { platforms: ["nf"] });
    expect(singleBadges[0].status).toBe("originals");
    expect(formatUnlockBadgeTitle(singleBadges[0])).toBe("Netflix（JP） 仅自制");
  });
});
