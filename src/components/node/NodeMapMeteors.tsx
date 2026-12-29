import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { REDUCED_MOTION_QUERY } from "@/utils/mediaQuery";

// 节奏与并发集中在这里：舒缓从容的数据流动，不喧宾夺主。
const LAUNCH_MIN_MS = 1150;
const LAUNCH_MAX_MS = 2300;
const FIRST_LAUNCH_MIN_MS = 400;
const FIRST_LAUNCH_MAX_MS = 900;
const MAX_CONCURRENT = 6;
const ROUTE_HOLD_MS = 700;
const ROUTE_FADE_MS = 600;
const DURATION_MIN_MS = 1800;
const DURATION_MAX_MS = 3400;
const MIN_BRIGHTNESS = 0.68;
const MAX_BRIGHTNESS = 0.96;
const BIDIRECTIONAL_CHANCE = 0.32;
const RIPPLE_DURATION_MS = 1250;

type FlowTone = "up" | "down";

interface MeshLink {
  key: string;
  from: string;
  to: string;
  path: string;
}

interface Meteor {
  id: number;
  from: string;
  to: string;
  path: string;
  endX: number;
  endY: number;
  duration: number;
  delay: number;
  brightness: number;
  tone: FlowTone;
}

interface ArrivalRipple {
  id: number;
  x: number;
  y: number;
  tone: FlowTone;
}

function randomBetween(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function buildArcPath(x1: number, y1: number, x2: number, y2: number, sign = 1) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const distance = Math.hypot(dx, dy);
  const bend = Math.min(72, Math.max(18, distance * 0.22));
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - bend * sign;
  return `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
}

/**
 * 为在线地区构建稀疏、克制的常驻拓扑骨架：
 * - 地区 <= 6 时全连接形成完整星网；
 * - 地区 > 6 时每个地区连 2 条近邻 + 1 条跨洲远端枢纽，避免连线过多糊成一团。
 */
function buildTopologyMesh(
  codes: string[],
  coordinates: Record<string, number[]>,
): MeshLink[] {
  if (codes.length < 2) return [];
  const edgeMap = new Map<string, MeshLink>();

  const addLink = (a: string, b: string) => {
    if (a === b) return;
    const [first, second] = a < b ? [a, b] : [b, a];
    const key = `${first}:${second}`;
    if (edgeMap.has(key)) return;
    const p1 = coordinates[first];
    const p2 = coordinates[second];
    if (!p1 || !p2) return;
    edgeMap.set(key, {
      key,
      from: first,
      to: second,
      path: buildArcPath(p1[0], p1[1], p2[0], p2[1], 1),
    });
  };

  if (codes.length <= 6) {
    for (let i = 0; i < codes.length; i += 1) {
      for (let j = i + 1; j < codes.length; j += 1) {
        addLink(codes[i], codes[j]);
      }
    }
    return [...edgeMap.values()];
  }

  for (const source of codes) {
    const [x1, y1] = coordinates[source];
    const sorted = codes
      .filter((code) => code !== source)
      .map((code) => {
        const [x2, y2] = coordinates[code];
        return { code, dist: Math.hypot(x2 - x1, y2 - y1) };
      })
      .sort((left, right) => left.dist - right.dist);

    for (const neighbor of sorted.slice(0, 2)) addLink(source, neighbor.code);
    const far = sorted[sorted.length - 1];
    if (far) addLink(source, far.code);
  }

  return [...edgeMap.values()];
}

/** 按地区实时网速加权抽样：流量越活跃的地区，收发光流的权重越高。 */
function pickWeightedIndex(
  codes: string[],
  activity: Record<string, number>,
  excludeIndex = -1,
): number {
  let totalWeight = 0;
  const weights = codes.map((code, index) => {
    if (index === excludeIndex) return 0;
    const bytesPerSec = activity[code] ?? 0;
    const weight = 1 + Math.log10(1 + Math.max(0, bytesPerSec) / 1024);
    totalWeight += weight;
    return weight;
  });

  if (totalWeight <= 0) {
    const fallback = (excludeIndex + 1) % codes.length;
    return fallback;
  }

  let threshold = Math.random() * totalWeight;
  for (let i = 0; i < weights.length; i += 1) {
    threshold -= weights[i];
    if (threshold <= 0 && i !== excludeIndex) return i;
  }
  return excludeIndex === 0 ? 1 : 0;
}

export function NodeMapMeteors({
  regionCodes,
  coordinates,
  regionActivity,
  activeRegion,
}: {
  regionCodes: string;
  coordinates: Record<string, number[]>;
  /** 各地区实时吞吐（bytes/s），通过 ref 消费不重建定时器。 */
  regionActivity?: Record<string, number>;
  /** 当前悬停或选中的地区码，用于高亮相连航线。 */
  activeRegion?: string | null;
}) {
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY, true);
  const [meteors, setMeteors] = useState<Meteor[]>([]);
  const [ripples, setRipples] = useState<ArrivalRipple[]>([]);
  const activityRef = useRef<Record<string, number>>({});
  activityRef.current = regionActivity ?? {};

  const parsedCodes = useMemo(
    () => regionCodes.split(",").filter((code) => Boolean(code && coordinates[code])),
    [coordinates, regionCodes],
  );

  const meshLinks = useMemo(
    () => buildTopologyMesh(parsedCodes, coordinates),
    [coordinates, parsedCodes],
  );

  useEffect(() => {
    setMeteors([]);
    setRipples([]);
    if (reducedMotion || parsedCodes.length < 2) return;

    let stopped = false;
    let nextId = 0;
    let live = 0;
    let launchTimer: number | undefined;
    const timers = new Set<number>();

    function trackTimer(callback: () => void, ms: number) {
      const handle = window.setTimeout(() => {
        timers.delete(handle);
        if (!stopped) callback();
      }, ms);
      timers.add(handle);
    }

    function nextLaunchDelay(first: boolean) {
      return first
        ? randomBetween(FIRST_LAUNCH_MIN_MS, FIRST_LAUNCH_MAX_MS)
        : randomBetween(LAUNCH_MIN_MS, LAUNCH_MAX_MS);
    }

    function schedule(delay: number) {
      launchTimer = window.setTimeout(tick, delay);
    }

    function spawnOne(
      fromCode: string,
      toCode: string,
      tone: FlowTone,
      delayOffset = 0,
      arcSign = 1,
    ) {
      const p1 = coordinates[fromCode];
      const p2 = coordinates[toCode];
      if (!p1 || !p2) return;

      const activityRate =
        (activityRef.current[fromCode] ?? 0) + (activityRef.current[toCode] ?? 0);
      // 实时网速越高，传输光流略微提速并更明亮，但整体保持舒缓节奏。
      const speedBoost = Math.min(0.18, Math.log10(1 + activityRate / 16_384) * 0.06);
      const duration = randomBetween(DURATION_MIN_MS, DURATION_MAX_MS) * (1 - speedBoost);
      const delay = delayOffset + Math.random() * 100;
      const brightness = Math.min(
        1,
        randomBetween(MIN_BRIGHTNESS, MAX_BRIGHTNESS) + speedBoost * 0.25,
      );

      const meteor: Meteor = {
        id: ++nextId,
        from: fromCode,
        to: toCode,
        path: buildArcPath(p1[0], p1[1], p2[0], p2[1], arcSign),
        endX: p2[0],
        endY: p2[1],
        duration,
        delay,
        brightness,
        tone,
      };
      const arrivalAt = meteor.delay + meteor.duration;
      const lifetime = arrivalAt + ROUTE_HOLD_MS + ROUTE_FADE_MS;

      live += 1;
      setMeteors((current) => [...current, meteor]);

      // 到达目标地区时触发微光扩散涟漪。
      trackTimer(() => {
        const rippleId = ++nextId;
        setRipples((current) => [
          ...current,
          { id: rippleId, x: meteor.endX, y: meteor.endY, tone: meteor.tone },
        ]);
        trackTimer(() => {
          setRipples((current) => current.filter((item) => item.id !== rippleId));
        }, RIPPLE_DURATION_MS);
      }, arrivalAt);

      trackTimer(() => {
        live = Math.max(0, live - 1);
        setMeteors((current) => current.filter((item) => item.id !== meteor.id));
      }, lifetime);
    }

    function emit() {
      const fromIdx = pickWeightedIndex(parsedCodes, activityRef.current);
      const toIdx = pickWeightedIndex(parsedCodes, activityRef.current, fromIdx);
      const fromCode = parsedCodes[fromIdx];
      const toCode = parsedCodes[toIdx];
      const primaryTone: FlowTone = Math.random() < 0.52 ? "down" : "up";
      spawnOne(fromCode, toCode, primaryTone, 0, 1);

      // 一定概率触发双向对流，表现节点间真实双向交互。
      if (live < MAX_CONCURRENT && Math.random() < BIDIRECTIONAL_CHANCE) {
        const returnTone: FlowTone = primaryTone === "down" ? "up" : "down";
        spawnOne(toCode, fromCode, returnTone, 190, 0.72);
      }
    }

    function tick() {
      if (stopped) return;
      if (live < MAX_CONCURRENT) emit();
      schedule(nextLaunchDelay(false));
    }

    function clearTimers() {
      if (launchTimer !== undefined) window.clearTimeout(launchTimer);
      launchTimer = undefined;
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
      live = 0;
    }

    function onVisibilityChange() {
      clearTimers();
      setMeteors([]);
      setRipples([]);
      if (!document.hidden) schedule(nextLaunchDelay(true));
    }

    if (!document.hidden) {
      schedule(nextLaunchDelay(true));
      // 首屏稍后补发第二条，避免刚进页时过于安静。
      if (parsedCodes.length >= 3) {
        trackTimer(() => {
          if (live < MAX_CONCURRENT) emit();
        }, 900);
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stopped = true;
      clearTimers();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [coordinates, parsedCodes, reducedMotion]);

  if (meshLinks.length === 0) return null;

  return (
    <g className="node-map-flow-layer" aria-hidden="true">
      <g className="node-map-mesh">
        {meshLinks.map((link) => {
          const highlighted =
            Boolean(activeRegion) &&
            (link.from === activeRegion || link.to === activeRegion);
          return (
            <path
              key={link.key}
              d={link.path}
              className={`node-map-mesh-link${highlighted ? " is-highlighted" : ""}`}
            />
          );
        })}
      </g>

      {!reducedMotion && meteors.length > 0 && (
        <g className="node-map-meteors">
          {meteors.map((meteor) => (
            <MeteorSprite
              key={meteor.id}
              meteor={meteor}
              highlighted={
                Boolean(activeRegion) &&
                (meteor.from === activeRegion || meteor.to === activeRegion)
              }
            />
          ))}
        </g>
      )}

      {!reducedMotion && ripples.length > 0 && (
        <g className="node-map-ripples">
          {ripples.map((ripple) => (
            <circle
              key={ripple.id}
              cx={ripple.x}
              cy={ripple.y}
              r={5.5}
              className="node-map-arrival-ripple"
              data-tone={ripple.tone}
            />
          ))}
        </g>
      )}
    </g>
  );
}

function MeteorSprite({
  meteor,
  highlighted,
}: {
  meteor: Meteor;
  highlighted: boolean;
}) {
  const maskId = useId();
  const motionRef = useRef<SVGAnimationElement>(null);

  useEffect(() => {
    motionRef.current?.beginElementAt(meteor.delay / 1000);
  }, [meteor]);

  return (
    <g
      className={`node-map-meteor${highlighted ? " is-highlighted" : ""}`}
      data-tone={meteor.tone}
      style={
        {
          animationDuration: `160ms, ${ROUTE_FADE_MS}ms`,
          animationDelay: `${meteor.delay}ms, ${meteor.delay + meteor.duration + ROUTE_HOLD_MS}ms`,
          "--meteor-brightness": String(meteor.brightness),
        } as CSSProperties
      }
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="-100" y="-100" width="1200" height="620">
          <path
            d={meteor.path}
            pathLength="1"
            fill="none"
            stroke="white"
            strokeWidth="8"
            strokeDasharray="1"
            strokeDashoffset="1"
            className="node-map-route-reveal"
            style={{
              animationDuration: `${meteor.duration}ms`,
              animationDelay: `${meteor.delay}ms`,
            }}
          />
        </mask>
      </defs>
      <path d={meteor.path} className="node-map-route-glow" mask={`url(#${maskId})`} />
      <path d={meteor.path} className="node-map-route" mask={`url(#${maskId})`} />
      <g>
        <circle r="4.6" className="node-map-packet-halo" />
        <circle r="2.1" className="node-map-packet-core" />
        <path d="M -5 -2.4 L 0.6 0 L -5 2.4" className="node-map-route-tip" />
        <animateMotion
          ref={motionRef}
          path={meteor.path}
          dur={`${meteor.duration}ms`}
          rotate="auto"
          begin="indefinite"
          fill="freeze"
        />
      </g>
    </g>
  );
}
