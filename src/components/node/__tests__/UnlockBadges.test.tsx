import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { UnlockBadges } from "@/components/node/UnlockBadges";
import type { UnlockServiceStatus } from "@/services/unlockTest";

function service(
  id: string,
  name: string,
  unlocked = true,
  region = "US",
): UnlockServiceStatus {
  return { id, name, displayName: name, region, unlocked };
}

describe("UnlockBadges component", () => {
  it("renders unlocked green pills and blocked light-red pills with tooltips", () => {
    const html = renderToStaticMarkup(
      <UnlockBadges
        services={[
          service("youtube", "YouTube Premium", true, "US"),
          service("netflix", "Netflix", true, "JP"),
          service("disney", "Disney+", true, "SG"),
          service("chatgpt", "ChatGPT", false, "HK"),
          service("tiktok", "TikTok", true, "JP"),
          service("primevideo", "Prime Video", true, "US"),
          service("bilibili", "Bilibili", true, "TW"),
        ]}
      />,
    );

    expect(html).toContain(">YT<");
    expect(html).toContain(">NF<");
    expect(html).toContain(">D+<");
    expect(html).toContain(">GPT<");
    expect(html).toContain(">TT<");
    expect(html).toContain(">PV<");
    expect(html).toContain('title="Netflix（JP） 已解锁"');
    expect(html).toContain('class="unlock-badge is-blocked" title="ChatGPT（HK） 未解锁"');
    expect(html).not.toContain(">BILI<");
  });

  it("renders nothing when the node has no unlock records at all", () => {
    expect(renderToStaticMarkup(<UnlockBadges services={null} />)).toBe("");
    expect(renderToStaticMarkup(<UnlockBadges services={[]} />)).toBe("");
  });

  it("renders blocked badges in light-red when a node was probed as not unlocked", () => {
    const html = renderToStaticMarkup(
      <UnlockBadges
        services={[service("netflix", "Netflix", false, "HK")]}
        platforms={["nf"]}
      />,
    );
    expect(html).toContain('class="unlock-badge is-blocked"');
    expect(html).toContain(">NF<");
  });

  it("applies compact, mini, and list density classes cleanly", () => {
    const compactHtml = renderToStaticMarkup(
      <UnlockBadges services={[service("netflix", "Netflix", true, "US")]} compact />,
    );
    const miniHtml = renderToStaticMarkup(
      <UnlockBadges services={[service("netflix", "Netflix", true, "US")]} mini />,
    );
    const listHtml = renderToStaticMarkup(
      <UnlockBadges services={[service("netflix", "Netflix", true, "US")]} list />,
    );

    expect(compactHtml).toContain('class="unlock-badges is-compact"');
    expect(miniHtml).toContain('class="unlock-badges is-mini"');
    expect(listHtml).toContain('class="unlock-badges is-list"');
  });

  it("renders Netflix originals badges in amber (.is-partial) without .is-blocked", () => {
    const html = renderToStaticMarkup(
      <UnlockBadges
        badges={[
          {
            key: "nf",
            id: "nf",
            label: "NF",
            name: "Netflix",
            status: "originals",
            region: "US",
            measuredAt: null,
          },
        ]}
      />,
    );

    expect(html).toContain('class="unlock-badge is-partial"');
    expect(html).not.toContain("is-blocked");
    expect(html).toContain('title="Netflix（US） 仅自制"');
  });
});
