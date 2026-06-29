import { type GraphLabel, graphlib, layout as runDagreLayout } from "@dagrejs/dagre";
import type { Edge, Node } from "@xyflow/react";
import type { z } from "zod";

import type { entityRecordSchema, linkRecordSchema } from "#/lib/entities/api.ts";

export type EntityRecord = z.infer<typeof entityRecordSchema>;
export type LinkRecord = z.infer<typeof linkRecordSchema>;

/** Flow direction passed to dagre `rankdir`: left-to-right or top-to-bottom. */
export type GraphDirection = "LR" | "TB";

export type EntityNodeData = {
  entity: EntityRecord;
  /** True when this entity is the source or target of at least one link. */
  connected: boolean;
  /** Layout direction, so the node renders its handles on the correct sides. */
  direction: GraphDirection;
  /** Rendered node width; kept in sync with the width used for dagre spacing. */
  width: number;
};

export type EntityFlowNode = Node<EntityNodeData, "entity">;
export type OntologyFlowEdge = Edge;

export type OntologyGraph = {
  nodes: EntityFlowNode[];
  edges: OntologyFlowEdge[];
  /** Links whose source or target entity is missing from the entity set. */
  orphanLinkCount: number;
};

/** Default node width; shared with the rendered node so dagre spacing matches layout. */
export const NODE_WIDTH = 256;
/** Narrower nodes for small viewports so more of the diagram fits on screen. */
export const MOBILE_NODE_WIDTH = 220;
const NODE_HEADER_HEIGHT = 46;
const NODE_BODY_PADDING = 14;
const NODE_ROW_HEIGHT = 22;

/** Columns past this are collapsed into a "+N more" row inside the node. */
export const MAX_VISIBLE_COLUMNS = 10;

function userColumns(entity: EntityRecord) {
  return entity.columns.filter((column) => column.name !== "id");
}

/** Number of column rows the node renders, including the "+N more" summary row. */
function visibleColumnRowCount(entity: EntityRecord): number {
  const count = userColumns(entity).length;
  if (count <= MAX_VISIBLE_COLUMNS) {
    return count;
  }
  return MAX_VISIBLE_COLUMNS + 1;
}

function estimateNodeHeight(entity: EntityRecord): number {
  const rows = visibleColumnRowCount(entity);
  return NODE_HEADER_HEIGHT + NODE_BODY_PADDING + rows * NODE_ROW_HEIGHT;
}

type ResolvedLink = { id: number; source: string; target: string; linkName: string };

type LayoutNodeLabel = { width: number; height: number; x?: number; y?: number };
type LayoutEdgeLabel = Record<string, never>;

export type BuildOntologyGraphOptions = {
  /** Layout direction; defaults to left-to-right. Use `TB` for narrow viewports. */
  direction?: GraphDirection;
  /** Node width; defaults to {@link NODE_WIDTH}. */
  nodeWidth?: number;
};

/**
 * Builds a deterministic entity-relationship graph from the ontology registry.
 *
 * Nodes are entities; edges are links drawn source -> target (foreign-key
 * direction). Links pointing at entities that are not present (orphaned or not
 * yet loaded) are skipped and counted so the UI can surface the discrepancy.
 */
export function buildOntologyGraph(
  entities: EntityRecord[],
  links: LinkRecord[],
  options: BuildOntologyGraphOptions = {},
): OntologyGraph {
  const direction = options.direction ?? "LR";
  const nodeWidth = options.nodeWidth ?? NODE_WIDTH;
  const entityByName = new Map(entities.map((entity) => [entity.name, entity]));

  const validLinks: ResolvedLink[] = [];
  for (const link of links) {
    if (
      link.source !== null &&
      link.target !== null &&
      entityByName.has(link.source) &&
      entityByName.has(link.target)
    ) {
      // Narrowed to string by the null checks above; no cast required.
      validLinks.push({
        id: link.id,
        source: link.source,
        target: link.target,
        linkName: link.linkName,
      });
    }
  }
  const orphanLinkCount = links.length - validLinks.length;

  const connectedNames = new Set<string>();
  for (const link of validLinks) {
    connectedNames.add(link.source);
    connectedNames.add(link.target);
  }

  const graph = new graphlib.Graph<GraphLabel, LayoutNodeLabel, LayoutEdgeLabel>();
  graph.setGraph({ rankdir: direction, nodesep: 48, ranksep: 96, marginx: 24, marginy: 24 });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const entity of entities) {
    graph.setNode(entity.name, { width: nodeWidth, height: estimateNodeHeight(entity) });
  }

  for (const link of validLinks) {
    graph.setEdge(link.source, link.target);
  }

  runDagreLayout(graph);

  const nodes: EntityFlowNode[] = entities.map((entity) => {
    const positioned = graph.node(entity.name);
    const width = positioned.width;
    const height = positioned.height;

    return {
      id: entity.name,
      type: "entity",
      // dagre reports node centers; React Flow positions from the top-left corner.
      position: {
        x: (positioned.x ?? 0) - width / 2,
        y: (positioned.y ?? 0) - height / 2,
      },
      data: { entity, connected: connectedNames.has(entity.name), direction, width: nodeWidth },
    };
  });

  const edges: OntologyFlowEdge[] = validLinks.map((link) => ({
    id: `link-${link.id}`,
    source: link.source,
    target: link.target,
    label: link.linkName,
    type: "smoothstep",
    markerEnd: { type: "arrowclosed" },
  }));

  return { nodes, edges, orphanLinkCount };
}
