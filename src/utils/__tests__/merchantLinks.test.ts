import { describe, expect, it } from "vitest";
import {
  normalizeNodeMerchantLinks,
  sanitizeMerchantIconUrl,
  sanitizeMerchantUrl,
} from "@/utils/merchantLinks";

describe("merchantLinks sanitization", () => {
  it("accepts http and https merchant URLs and rejects unsafe or schemeless values", () => {
    expect(sanitizeMerchantUrl(" https://merchant.example.com/plan?id=1 ")).toBe(
      "https://merchant.example.com/plan?id=1",
    );
    expect(sanitizeMerchantUrl("http://merchant.example.com")).toBe(
      "http://merchant.example.com",
    );
    expect(sanitizeMerchantUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeMerchantUrl("JAVASCRIPT:alert(1)")).toBe("");
    expect(sanitizeMerchantUrl("data:text/html,<script>alert(1)</script>")).toBe("");
    expect(sanitizeMerchantUrl("//evil.example.com")).toBe("");
    expect(sanitizeMerchantUrl("merchant.example.com")).toBe("");
    expect(sanitizeMerchantUrl("/relative/path")).toBe("");
    expect(sanitizeMerchantUrl("https://user:pass@merchant.example.com")).toBe("");
  });

  it("accepts http(s) and same-origin absolute path icon URLs while rejecting unsafe schemes", () => {
    expect(sanitizeMerchantIconUrl("https://cdn.example.com/logo.png")).toBe(
      "https://cdn.example.com/logo.png",
    );
    expect(sanitizeMerchantIconUrl("/images/merchant/logo.svg")).toBe(
      "/images/merchant/logo.svg",
    );
    expect(sanitizeMerchantIconUrl("//cdn.example.com/logo.png")).toBe("");
    expect(sanitizeMerchantIconUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeMerchantIconUrl("data:image/svg+xml,<svg/>")).toBe("");
    expect(sanitizeMerchantIconUrl("logo.png")).toBe("");
  });

  it("drops unsafe links and icons during normalizeNodeMerchantLinks", () => {
    expect(
      normalizeNodeMerchantLinks({
        " node-1 ": {
          url: " https://merchant.example.com ",
          iconUrl: " /assets/logo.png ",
        },
        "node-xss": {
          url: "javascript:alert(1)",
          iconUrl: "data:text/html,boom",
        },
        "node-partial": {
          url: "https://ok.example.com",
          iconUrl: "javascript:void(0)",
        },
      }),
    ).toEqual({
      "node-1": {
        url: "https://merchant.example.com",
        iconUrl: "/assets/logo.png",
      },
      "node-partial": {
        url: "https://ok.example.com",
        iconUrl: "",
      },
    });
  });
});
