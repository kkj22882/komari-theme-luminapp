import type { NodeInfo } from "@/types/komari";
import { getDisplayRegionCode } from "@/utils/geo";

export interface SearchableNodeSource {
  uuid: string;
  name?: string | null;
  group?: string | null;
  region?: string | null;
  tags?: string | null;
  public_remark?: string | null;
  os?: string | null;
  cpu_name?: string | null;
}

export function buildNodeSearchHaystack(node: SearchableNodeSource | Pick<NodeInfo, "uuid" | "name" | "group" | "region" | "tags" | "public_remark" | "os" | "cpu_name">): string {
  const regionCode = getDisplayRegionCode(node.region ?? "");
  return [
    node.name,
    node.group,
    node.region,
    regionCode,
    node.tags,
    node.public_remark,
    node.os,
    node.cpu_name,
    node.uuid,
  ]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .toLowerCase();
}

export function matchesNodeSearchQuery(
  node: SearchableNodeSource,
  rawQuery: string,
): boolean {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return true;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = buildNodeSearchHaystack(node);
  return tokens.every((token) => haystack.includes(token));
}
