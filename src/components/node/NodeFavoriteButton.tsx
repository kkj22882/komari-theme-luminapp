import type { MouseEvent } from "react";
import { Star } from "lucide-react";
import { clsx } from "clsx";
import { toggleFavoriteNodeUuid, useIsNodeFavorite } from "@/hooks/useNodeFavorites";

export function NodeFavoriteButton({
  uuid,
  nodeName,
  className,
  size = 14,
}: {
  uuid: string;
  nodeName: string;
  className?: string;
  size?: number;
}) {
  const favorite = useIsNodeFavorite(uuid);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    toggleFavoriteNodeUuid(uuid);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={favorite}
      aria-label={favorite ? `取消收藏 ${nodeName}` : `收藏 ${nodeName}`}
      title={favorite ? "已收藏（点击取消）" : "收藏此节点"}
      className={clsx("node-favorite-button", favorite && "is-favorite", className)}
    >
      <Star size={size} fill={favorite ? "currentColor" : "none"} />
    </button>
  );
}
