import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { SiteFooter } from "@/components/shell/SiteFooter";

function render(pathname = "/") {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[pathname]}>
      <SiteFooter />
    </MemoryRouter>,
  );
}

function textContent(html: string) {
  // 只去掉标签，不插入分隔符：社名必须保持 "Powered by Komari Monitor." 原样可读。
  return html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

describe("SiteFooter", () => {
  // Komari 主题规范要求保留这一行署名，改动页脚时不能把它弄丢。
  it("keeps the Komari attribution", () => {
    const html = render();
    expect(textContent(html)).toContain("Powered by Komari Monitor.");
    expect(html).toContain('href="https://github.com/komari-monitor/komari"');
  });

  it("provides persistent entries for the secondary pages", () => {
    const html = render("/traffic");
    for (const href of ['href="/"', 'href="/traffic"', 'href="/assets"']) {
      expect(html).toContain(href);
    }
  });

  it("marks the current page in the navigation", () => {
    expect(render("/traffic")).toContain('aria-current="page"');
    expect(render("/")).toContain('aria-current="page"');
  });
});
