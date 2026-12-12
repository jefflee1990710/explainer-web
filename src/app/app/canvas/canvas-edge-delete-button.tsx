"use client";

// Selected connections retain their interaction controls while routing around visible cards.

import { useId, useMemo, type MouseEvent, type PointerEvent } from "react";
import {
  BaseEdge,
  EdgeToolbar,
  useReactFlow,
  useNodesStore,
  type NodesStore,
  type EdgeProps,
} from "@xyflow/react";
import { Trash2 } from "lucide-react";
import { routeCanvasEdge, type EdgeObstacle } from "./canvas-edge-routing";
import { useI18n } from "@/presentation/components/i18n-provider";

// One geometry projection per node-store update, shared by every edge.
const obstacleCache = new WeakMap<NodesStore, string>();
function visibleGeometry(state: NodesStore): string {
  const cached = obstacleCache.get(state);
  if (cached) return cached;
  const result: EdgeObstacle[] = [];
  for (const node of state.nodeLookup.values()) {
    const group = node.data.group;
    const collapsed = group && typeof group === "object" && "collapsed" in group && group.collapsed === true;
    if (node.hidden || (node.type === "groupFrame" && !collapsed)) continue;
    const width = node.measured.width ?? node.width;
    const height = node.measured.height ?? node.height;
    if (!width || !height) continue;
    result.push({ id: node.id, ...node.internals.positionAbsolute, width, height });
  }
  const geometry = JSON.stringify(result);
  obstacleCache.set(state, geometry);
  return geometry;
}

// Selected wires show the button. A locked wire keeps that button disabled.
export function connectionDeleteControl(edge: {
  selected?: boolean;
  deletable?: boolean;
}): "hidden" | "ready" | "locked" {
  if (!edge.selected) return "hidden";
  return edge.deletable === false ? "locked" : "ready";
}

export function CanvasEdgeDeleteButton({
  isZh,
  disabled,
  onDelete,
}: {
  isZh: boolean;
  disabled: boolean;
  onDelete: () => void;
}) {
  const label = disabled
    ? isZh
      ? "無法刪除連線"
      : "Cannot delete this connection"
    : isZh
      ? "刪除連線"
      : "Delete connection";

  const keepPointer = (event: PointerEvent<HTMLButtonElement> | MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  };

  return (
    <button
      type="button"
      data-canvas-edge-delete=""
      title={label}
      aria-label={label}
      disabled={disabled}
      onPointerDown={keepPointer}
      onMouseDown={keepPointer}
      onClick={(event) => {
        event.stopPropagation();
        if (disabled) return;
        onDelete();
      }}
      className={`nodrag nopan grid h-7 w-7 place-items-center rounded-full border shadow-lg backdrop-blur-md transition ${
        disabled
          ? "cursor-not-allowed border-white/10 bg-[#12161f]/80 text-white/30"
          : "cursor-pointer border-white/15 bg-[#12161f]/95 text-white/80 hover:border-rose-400/70 hover:bg-rose-500/20 hover:text-rose-200"
      }`}
    >
      <Trash2 className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

// The wire, label, hit area and delete control all follow the same derived path.
export function CanvasSelectableEdge(props: EdgeProps) {
  const { deleteElements } = useReactFlow();
  const { locale } = useI18n();
  const isZh = locale === "zh-Hant" || locale === "zh-Hans";
  const control = connectionDeleteControl(props);
  const markerId = `canvas-arrow-${useId().replace(/:/g, "")}`;
  const geometryKey = useNodesStore(visibleGeometry);
  const strokeColor = props.style?.stroke ?? "#c6f24b";
  const curvature = edgeCurvature(props.pathOptions);
  const { path, labelX, labelY } = useMemo(() => {
    const rectangles = JSON.parse(geometryKey) as EdgeObstacle[];
    const isEndpoint = (r: EdgeObstacle) => r.id === props.source || r.id === props.target;
    return routeCanvasEdge({
      sourceX: props.sourceX, sourceY: props.sourceY, sourcePosition: props.sourcePosition,
      targetX: props.targetX, targetY: props.targetY, targetPosition: props.targetPosition, curvature,
    }, rectangles.filter(r => !isEndpoint(r)), rectangles.filter(isEndpoint));
  },
  [geometryKey, props.source, props.target, props.sourceX, props.sourceY, props.sourcePosition,
    props.targetX, props.targetY, props.targetPosition, curvature]);

  return (
    <>
      {!props.markerEnd && <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill={strokeColor} />
        </marker>
      </defs>}
      <BaseEdge
        id={props.id}
        path={path}
        labelX={labelX}
        labelY={labelY}
        label={props.label}
        labelStyle={props.labelStyle}
        labelShowBg={props.labelShowBg}
        labelBgStyle={props.labelBgStyle}
        labelBgPadding={props.labelBgPadding}
        labelBgBorderRadius={props.labelBgBorderRadius}
        style={{ ...props.style, stroke: strokeColor }}
        markerEnd={props.markerEnd ?? `url(#${markerId})`}
        markerStart={props.markerStart}
        interactionWidth={props.interactionWidth}
      />
      {control === "hidden" ? null : (
        <EdgeToolbar edgeId={props.id} x={labelX} y={labelY} isVisible className="nodrag nopan">
          <CanvasEdgeDeleteButton
            isZh={isZh}
            disabled={control === "locked"}
            onDelete={() => {
              void deleteElements({ edges: [{ id: props.id }] });
            }}
          />
        </EdgeToolbar>
      )}
    </>
  );
}

export const CANVAS_EDGE_TYPES = { default: CanvasSelectableEdge };

// Edges can be selected. Node selection stays on the React Flow default.
export const CANVAS_DEFAULT_EDGE_OPTIONS = { selectable: true };

function edgeCurvature(pathOptions: EdgeProps["pathOptions"]): number | undefined {
  if (!pathOptions || typeof pathOptions !== "object" || !("curvature" in pathOptions)) return undefined;
  const curvature = pathOptions.curvature;
  return typeof curvature === "number" ? curvature : undefined;
}
