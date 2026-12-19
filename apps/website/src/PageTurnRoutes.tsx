import { useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import example from "./pageTurnExample.json";
import { usePageTurnComparison } from "./usePageTurnComparison";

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
const describeNode = (node: number) =>
  node === 0 ? "the opening page" : node === end ? "the end of the part" : `rest ${nodes[node].label}`;

function routesFrom(node: number): number[][] {
  if (node === end) return [[end]];
  return edges.flatMap(([from, to]) => (from === node ? routesFrom(to).map((suffix) => [node, ...suffix]) : []));
}

const routes = routesFrom(0).sort((a, b) => a.length - b.length);
const isChosen = (route: number[]) =>
  route.length === chosen.length && route.every((node, index) => node === chosen[index]);
const comparisonRoutes = [...routes.filter((route) => !isChosen(route)), chosen];
const routeLabel = (route: number[]) =>
  route
    .slice(1, -1)
    .map((node) => nodes[node].label)
    .join(" → ");

function routeTradeoff(route: number[]) {
  if (isChosen(route)) {
    const turns = chosen
      .slice(1, -1)
      .map((node) => nodes[node].label)
      .join(" and ");
    const seconds = example.planned.turns.map((turn) => turn.seconds).join(" and ");
    return `Selected layout: turns at ${turns}, with ${seconds} seconds of rest.`;
  }
  if (route.length > chosen.length) return "An extra turn compared with the selected layout.";
  if (route[1] !== chosen[1])
    return `An earlier first turn at ${nodes[route[1]].label} leaves more music to place afterward, which can make later pages harder to balance.`;
  return `An earlier final turn at ${nodes[route.at(-2)!].label} leaves more music to place afterward, which can make later pages harder to balance.`;
}

const x = (node: number) => 16 + (608 * nodes[node].measure) / example.measureCount;
const baseline = 188;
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
  const [pinned, setPinned] = useState<GraphTarget>();
  const target = hover ?? focus ?? pinned;
  const {
    figureRef,
    index: comparisonIndex,
    playing,
    pause,
    previous,
    next,
    toggle,
  } = usePageTurnComparison(comparisonRoutes.length, Boolean(target));
  const comparisonRoute = comparisonIndex < 0 ? chosen : comparisonRoutes[comparisonIndex];
  const route = target ? (target.arc?.selected ? chosen : target.arc?.route) : comparisonRoute;

  const visibleArcs = arcs.map((arc) => ({
    ...arc,
    active: target?.arc === arc || arc.from === target?.node || Boolean(route && includesEdge(route, arc.from, arc.to)),
  }));
  const nextStops = new Set(visibleArcs.filter(({ active }) => active).flatMap(({ from, to }) => [from, to]));
  const previewArc = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.target instanceof Element && event.target.closest(".page-turn-route-node")) return;
    const transform = event.currentTarget.getScreenCTM()?.inverse();
    if (!transform) return;
    const pointer = event.currentTarget.createSVGPoint();
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const position = pointer.matrixTransform(transform);
    let nearest: { arc: (typeof arcs)[number]; distance: number } | undefined;

    for (const path of event.currentTarget.querySelectorAll<SVGPathElement>(".page-turn-route-line")) {
      const arc = arcs.find(({ from, to }) => from === Number(path.dataset.from) && to === Number(path.dataset.to));
      if (!arc) continue;
      const length = path.getTotalLength();
      for (let offset = 0; offset <= length; offset += 10) {
        const point = path.getPointAtLength(Math.min(offset, length));
        const distance = Math.hypot(position.x - point.x, position.y - point.y);
        if (!nearest || distance < nearest.distance) nearest = { arc, distance };
      }
    }

    const arc = nearest && nearest.distance <= 12 ? nearest.arc : undefined;
    setHover((current) => (current && current.arc === arc && !current.node ? current : arc ? { arc } : undefined));
  };

  return (
    <figure
      ref={figureRef}
      onFocus={(event) => {
        if (event.target.closest("svg")) pause();
      }}
    >
      <svg
        className="page-turn-route-graph"
        viewBox="0 0 640 220"
        role="group"
        aria-label="Page-turn route graph"
        onPointerMove={previewArc}
        onPointerLeave={() => setHover(undefined)}
        onKeyDown={(event: ReactKeyboardEvent<SVGSVGElement>) => {
          if (event.key === "Escape") setPinned(undefined);
        }}
      >
        <rect className="page-turn-route-pointer-surface" width="640" height="220" />
        <line x1={x(0)} x2={x(end)} y1={baseline} y2={baseline} className="page-turn-route-ruler" />
        {visibleArcs.map(({ from, to, path, active, selected }) => (
          <path
            key={`${from}-${to}`}
            d={path}
            className="page-turn-route-line"
            data-from={from}
            data-to={to}
            data-tone={
              active
                ? isChosen(route ?? [])
                  ? "chosen"
                  : "highlight"
                : target || comparisonIndex >= 0
                  ? "muted"
                  : selected
                    ? "chosen"
                    : undefined
            }
          />
        ))}
        {nodes.map(({ label }, node) => {
          const endpoint = node === 0 || node === end;
          const next = edges.filter(([from]) => from === node).map(([, to]) => to);
          const nextLabels = next.map(describeNode);
          const accessibleLabel =
            node === 0
              ? `Opening page. Possible first turns: ${nextLabels.join(", ")}.`
              : endpoint
                ? label
                : `Rest ${label}. Possible next turns: ${nextLabels.join(", ")}.`;
          return (
            <g
              key={label}
              className="page-turn-route-node"
              data-selected={target || comparisonIndex >= 0 ? nextStops.has(node) : chosen.includes(node)}
              role={next.length ? "button" : "img"}
              aria-pressed={next.length ? pinned?.node === node : undefined}
              tabIndex={next.length ? 0 : undefined}
              aria-label={accessibleLabel}
              onPointerEnter={next.length ? () => setHover({ node }) : undefined}
              onPointerLeave={() => setHover(undefined)}
              onFocus={() => setFocus({ node })}
              onBlur={() => setFocus(undefined)}
              onClick={
                next.length ? () => setPinned((current) => (current?.node === node ? undefined : { node })) : undefined
              }
              onKeyDown={
                next.length
                  ? (event: ReactKeyboardEvent<SVGGElement>) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setPinned((current) => (current?.node === node ? undefined : { node }));
                      }
                    }
                  : undefined
              }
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
        <p>
          <strong>{routes.length} illustrative layout options.</strong> Each arc shows where the next turn could land.
          Hover, focus or select a rest to preview possible next turns.
        </p>
        <div className="page-turn-comparison-controls" role="group" aria-label="Layout comparison">
          <button
            type="button"
            aria-label="Previous layout"
            onClick={() => {
              setPinned(undefined);
              previous();
            }}
          >
            Previous
          </button>
          <button
            type="button"
            aria-label={playing ? "Pause comparison" : "Play comparison"}
            onClick={() => {
              if (!playing) setPinned(undefined);
              toggle();
            }}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            aria-label="Next layout"
            onClick={() => {
              setPinned(undefined);
              next();
            }}
          >
            Next
          </button>
        </div>
        <p className="page-turn-comparison-result" aria-live={playing ? "off" : "polite"} aria-atomic="true">
          {target
            ? "Exploring possible turns. Use the controls to resume the comparison."
            : comparisonIndex < 0
              ? `Selected layout: ${routeLabel(chosen)}.`
              : `Option ${comparisonIndex + 1} of ${comparisonRoutes.length}: ${routeLabel(comparisonRoute)}. ${routeTradeoff(comparisonRoute)}`}
        </p>
        <p className="page-turn-comparison-note">
          These routes illustrate tradeoffs; the planner&rsquo;s reasons for other layouts are not recorded here.
        </p>
      </figcaption>
    </figure>
  );
}
