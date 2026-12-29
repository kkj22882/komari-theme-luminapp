import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NodeHardwareBadges, NodeRuntimeBadges } from "@/components/node/NodeSpecBadges";

const GIB = 1024 ** 3;

describe("NodeSpecBadges components", () => {
  const mainlandNode = {
    region: "CN",
    cpu_cores: 4,
    cpu_name: "Intel(R) Xeon(R) Gold 6338 CPU @ 2.00GHz",
    mem_total: 8 * GIB,
    disk_total: 200 * GIB,
    virtualization: "KVM",
    arch: "x86_64",
    kernel_version: "6.1.0-21-amd64",
  };

  it("renders hardware spec badges in place of empty route slots", () => {
    const html = renderToStaticMarkup(
      <NodeHardwareBadges node={mainlandNode} density="large" />,
    );
    expect(html).toContain('class="node-spec-badges"');
    expect(html).toContain(">4C<");
    expect(html).toContain(">8G<");
    expect(html).toContain(">200G<");
    expect(html).toContain(">KVM<");
  });

  it("renders mainland CN and runtime badges in place of empty unlock slots", () => {
    const html = renderToStaticMarkup(
      <NodeRuntimeBadges node={mainlandNode} density="compact" />,
    );
    expect(html).toContain('class="unlock-badges is-runtime is-compact"');
    expect(html).toContain('class="unlock-badge is-runtime-item is-cn"');
    expect(html).toContain(">中国大陆<");
    expect(html).toContain(">Xeon 6338<");
    expect(html).toContain(">x86_64<");
  });
});
