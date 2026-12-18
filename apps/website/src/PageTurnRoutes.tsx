import { useState } from "react";
import example from "./pageTurnExample.json";

// Illustrative fit model from the example's engraved widths and page capacity, not a planner trace.
const edges: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 4],
  [1, 5],
  [2, 5],
  [3, 5],
  [3, 6],
  [4, 6],
  [5, 6],
  [5, 7],
  [6, 7],
];
const nodes = [
  { label: "Start of part", measure: 0 },
  ...example.candidates.map(({ label, first, last }) => ({ label, measure: (first + last + 1) / 2 })),
  { label: "End of part", measure: example.measureCount },
];
const end = nodes.length - 1;
const chosen = [0, ...example.candidates.flatMap(({ chosen }, index) => (chosen ? [index + 1] : [])), end];
const includesEdge = (path: number[], from: number, to: number) =>
  path.some((node, index) => node === from && path[index + 1] === to);

function routesFrom(node: number): number[][] {
  if (node === end) return [[end]];
  return edges.flatMap(([from, to]) => (from === node ? routesFrom(to).map((suffix) => [node, ...suffix]) : []));
}

const routes = routesFrom(0).sort((a, b) => a.length - b.length);
const x = (node: number) => 16 + (608 * nodes[node].measure) / example.measureCount;
const baseline = 139;
const arcs = edges
  .map(([from, to]) => {
    const height = Math.min(163, (x(to) - x(from)) * 0.63);
    return {
      from,
      to,
      height,
      path: `M${x(from)} ${baseline} C${x(from)} ${baseline - height} ${x(to)} ${baseline - height} ${x(to)} ${baseline}`,
      selected: includesEdge(chosen, from, to),
      route: routes.find((route) => includesEdge(route, from, to)),
    };
  })
  .sort((a, b) => Number(a.selected) - Number(b.selected) || b.height - a.height);

interface GraphTarget {
  node?: number;
  arc?: (typeof arcs)[number];
}

export function PageTurnRoutes() {
  const [hover, setHover] = useState<GraphTarget>();
  const [focus, setFocus] = useState<GraphTarget>();
  const target = hover ?? focus;
  const route = target?.arc?.selected ? chosen : target?.arc?.route;

  const visibleArcs = arcs.map((arc) => ({
    ...arc,
    active: target?.arc === arc || arc.from === target?.node || Boolean(route && includesEdge(route, arc.from, arc.to)),
  }));
  const nextStops = new Set(visibleArcs.filter(({ active }) => active).flatMap(({ from, to }) => [from, to]));

  return (
    <figure>
      <svg className="page-turn-route-graph" viewBox="0 0 640 160" role="group" aria-labelledby="turn-graph-caption">
        <line x1={x(0)} x2={x(end)} y1={baseline} y2={baseline} className="page-turn-route-ruler" />
        {visibleArcs.map(({ from, to, path, active, selected }) => (
          <path
            key={`${from}-${to}`}
            d={path}
            className="page-turn-route-line"
            data-tone={active ? "highlight" : target ? "muted" : selected ? "chosen" : undefined}
          />
        ))}
        {arcs.map((arc) => (
          <path
            key={`${arc.from}-${arc.to}`}
            d={arc.path}
            className="page-turn-route-hit"
            aria-label={`From ${nodes[arc.from].label} to ${nodes[arc.to].label}`}
            role="img"
            tabIndex={0}
            onPointerEnter={() => setHover({ arc })}
            onPointerLeave={() => setHover(undefined)}
            onFocus={() => setFocus({ arc })}
            onBlur={() => setFocus(undefined)}
          />
        ))}
        {nodes.map(({ label }, node) => {
          const endpoint = node === 0 || node === end;
          const next = edges.filter(([from]) => from === node).map(([, to]) => nodes[to].label);
          return (
            <g
              key={label}
              className="page-turn-route-node"
              data-selected={target ? nextStops.has(node) : chosen.includes(node)}
              role="img"
              tabIndex={next.length ? 0 : undefined}
              aria-label={next.length ? `${label}. Next: ${next.join(", ")}` : label}
              onPointerEnter={next.length ? () => setHover({ node }) : undefined}
              onPointerLeave={() => setHover(undefined)}
              onFocus={() => setFocus({ node })}
              onBlur={() => setFocus(undefined)}
            >
              <circle cx={x(node)} cy={baseline} r={endpoint ? 6 : 14} />
              {!endpoint && (
                <text x={x(node)} y={baseline} dy=".35em" textAnchor="middle">
                  {label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption id="turn-graph-caption">
        <strong>{routes.length} layout options in this example.</strong> Each arc shows where the next turn could land.
        The highlighted layout turns at{" "}
        {chosen
          .slice(1, -1)
          .map((node) => nodes[node].label)
          .join(" and ")}
        .
      </figcaption>
    </figure>
  );
}
