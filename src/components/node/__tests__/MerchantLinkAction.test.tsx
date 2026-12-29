import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MerchantLinkAction } from "@/components/node/MerchantLinkAction";

describe("MerchantLinkAction", () => {
  it("shows a disabled default icon when no merchant URL is configured", () => {
    const html = renderToStaticMarkup(
      <MerchantLinkAction className="card-action" />,
    );

    expect(html).toContain("merchant-link-action is-disabled");
    expect(html).toContain("未配置商家官网");
    expect(html).not.toContain("href=");
  });

  it("opens a configured merchant URL in a new tab", () => {
    const html = renderToStaticMarkup(
      <MerchantLinkAction
        className="card-action"
        link={{
          url: "https://merchant.example.com",
          iconUrl: "https://cdn.example.com/logo.png",
        }}
      />,
    );

    expect(html).toContain('href="https://merchant.example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('src="https://cdn.example.com/logo.png"');
  });

  it("refuses unsafe javascript/data protocols for both link and icon", () => {
    const unsafeLinkHtml = renderToStaticMarkup(
      <MerchantLinkAction
        className="card-action"
        link={{
          url: "javascript:alert(1)",
          iconUrl: "javascript:alert(2)",
        }}
      />,
    );
    expect(unsafeLinkHtml).toContain("merchant-link-action is-disabled");
    expect(unsafeLinkHtml).not.toContain("href=");
    expect(unsafeLinkHtml).not.toContain("<img");

    const unsafeIconHtml = renderToStaticMarkup(
      <MerchantLinkAction
        className="card-action"
        link={{
          url: "https://merchant.example.com",
          iconUrl: "data:image/svg+xml,<svg/>",
        }}
      />,
    );
    expect(unsafeIconHtml).toContain('href="https://merchant.example.com"');
    expect(unsafeIconHtml).not.toContain("<img");
  });
});
