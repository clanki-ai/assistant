import {
  Background,
  type ColorMode,
  Controls,
  type EdgeTypes,
  MiniMap,
  type NodeTypes,
  Panel,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import { useEffect, useMemo, useState } from "react";

import { EntityNode } from "#/components/graph/EntityNode.tsx";
import { useThemeMode } from "#/components/ThemeToggle.tsx";
import {
  buildOntologyGraph,
  type EntityRecord,
  type LinkRecord,
  MOBILE_NODE_WIDTH,
  NODE_WIDTH,
} from "#/lib/graph/layout.ts";

const nodeTypes: NodeTypes = { entity: EntityNode };
const edgeTypes: EdgeTypes = {};

const defaultEdgeOptions = {
  style: { strokeWidth: 1.5 },
  labelBgPadding: [6, 3] as [number, number],
  labelBgBorderRadius: 6,
};

function toColorMode(mode: "light" | "dark" | "auto"): ColorMode {
  return mode === "auto" ? "system" : mode;
}

/** Matches Tailwind's `sm` breakpoint; below it the graph stacks top-to-bottom. */
const NARROW_VIEWPORT_QUERY = "(max-width: 639px)";

function useIsNarrowViewport(): boolean {
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(NARROW_VIEWPORT_QUERY);
    const update = () => setIsNarrow(media.matches);

    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return isNarrow;
}

type OntologyGraphProps = {
  entities: EntityRecord[];
  links: LinkRecord[];
};

export function OntologyGraph({ entities, links }: OntologyGraphProps) {
  const { mode } = useThemeMode();
  const isNarrow = useIsNarrowViewport();
  const graph = useMemo(
    () =>
      buildOntologyGraph(entities, links, {
        direction: isNarrow ? "TB" : "LR",
        nodeWidth: isNarrow ? MOBILE_NODE_WIDTH : NODE_WIDTH,
      }),
    [entities, links, isNarrow],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(graph.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(graph.edges);

  // Re-seed the canvas whenever the ontology data changes (entity/link added via chat).
  useEffect(() => {
    setNodes(graph.nodes);
    setEdges(graph.edges);
  }, [graph, setNodes, setEdges]);

  return (
    <ReactFlow
      // Remount when the layout direction flips so fitView re-runs for the new orientation.
      key={isNarrow ? "tb" : "lr"}
      colorMode={toColorMode(mode)}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      defaultEdgeOptions={defaultEdgeOptions}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      nodesConnectable={false}
      elementsSelectable
      fitView
      fitViewOptions={{ padding: isNarrow ? 0.12 : 0.2, maxZoom: 1 }}
      minZoom={0.1}
      proOptions={{ hideAttribution: false }}
    >
      <Background gap={20} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable className="!hidden sm:!block" />
      <Panel
        position="top-left"
        className="rounded-lg border border-border bg-background/90 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur-sm"
      >
        {entities.length} {entities.length === 1 ? "entity" : "entities"} · {edges.length}{" "}
        {edges.length === 1 ? "link" : "links"}
        {graph.orphanLinkCount > 0 ? (
          <span className="text-amber-600 dark:text-amber-500">
            {" "}
            · {graph.orphanLinkCount} unresolved
          </span>
        ) : null}
      </Panel>
    </ReactFlow>
  );
}
