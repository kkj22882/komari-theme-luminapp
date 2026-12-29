import { describe, expect, it } from "vitest";
import {
  mergeRouteProbeCityResults,
  routeProbeCityAvailability,
} from "@/utils/routeProbeResults";

describe("route probe city results", () => {
  it("merges one city without dropping the others or mutating the input", () => {
    const current = {
      a: { beijing: "tag-bj" },
      b: { shanghai: "tag-sh" },
    };

    const next = mergeRouteProbeCityResults(current, "guangzhou", {
      a: "tag-gz",
      c: "tag-gz2",
    });

    expect(next).toEqual({
      a: { beijing: "tag-bj", guangzhou: "tag-gz" },
      b: { shanghai: "tag-sh" },
      c: { guangzhou: "tag-gz2" },
    });
    expect(current.a).toEqual({ beijing: "tag-bj" });
  });

  it("reports available cities in 北上广 order", () => {
    expect(routeProbeCityAvailability({})).toEqual([]);
    expect(
      routeProbeCityAvailability({
        a: { guangzhou: "t" },
        b: { beijing: "t" },
        c: { shanghai: "t" },
      }),
    ).toEqual(["beijing", "shanghai", "guangzhou"]);
    expect(
      routeProbeCityAvailability({ a: { beijing: "t" }, b: { shanghai: "t" } }),
    ).toEqual(["beijing", "shanghai"]);
  });

  it("ignores empty client ids and empty tags", () => {
    expect(mergeRouteProbeCityResults({}, "beijing", {})).toEqual({});
    expect(mergeRouteProbeCityResults({}, "beijing", { " ": "tag" })).toEqual({});
    expect(mergeRouteProbeCityResults({}, "beijing", { a: "" })).toEqual({});
  });
});
