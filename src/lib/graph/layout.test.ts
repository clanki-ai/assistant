import { describe, expect, it } from "vitest";

import { buildOntologyGraph, type EntityRecord, type LinkRecord } from "#/lib/graph/layout.ts";

function entity(name: string, columnNames: string[] = []): EntityRecord {
  return {
    id: name.length,
    name,
    managedBy: null,
    contractVersion: null,
    createdAt: new Date("2024-01-01T00:00:00.000Z"),
    columns: [
      { name: "id", type: "integer", required: true },
      ...columnNames.map((columnName) => ({
        name: columnName,
        type: "text" as const,
        required: false,
      })),
    ],
  };
}

function link(
  id: number,
  source: string | null,
  target: string | null,
  linkName: string,
): LinkRecord {
  return {
    id,
    source,
    target,
    linkName,
    columnName: `${linkName}_id`,
    createdAt: new Date("2024-01-01T00:00:00.000Z"),
  };
}

describe("buildOntologyGraph", () => {
  it("creates one node per entity", () => {
    const { nodes } = buildOntologyGraph([entity("project"), entity("task")], []);

    expect(nodes).toHaveLength(2);
    expect(nodes.map((node) => node.id).toSorted()).toEqual(["project", "task"]);
    expect(nodes.map((node) => node.type)).toEqual(["entity", "entity"]);
  });

  it("creates an edge per valid link in source -> target direction", () => {
    const links = [link(1, "task", "project", "belongs_to")];
    const { edges } = buildOntologyGraph([entity("project"), entity("task")], links);

    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      id: "link-1",
      source: "task",
      target: "project",
      label: "belongs_to",
    });
  });

  it("marks entities referenced by a link as connected", () => {
    const { nodes } = buildOntologyGraph(
      [entity("project"), entity("task"), entity("lonely")],
      [link(1, "task", "project", "belongs_to")],
    );

    const connected = Object.fromEntries(nodes.map((node) => [node.id, node.data.connected]));
    expect(connected).toEqual({ project: true, task: true, lonely: false });
  });

  it("skips links that reference a missing entity and counts them as orphans", () => {
    const links = [
      link(1, "task", "project", "belongs_to"),
      link(2, "task", "ghost", "haunts"),
      link(3, null, "project", "broken"),
    ];
    const { edges, orphanLinkCount } = buildOntologyGraph(
      [entity("project"), entity("task")],
      links,
    );

    expect(edges).toHaveLength(1);
    expect(orphanLinkCount).toBe(2);
  });

  it("supports self-referential links", () => {
    const { edges } = buildOntologyGraph(
      [entity("person")],
      [link(1, "person", "person", "manager")],
    );

    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ source: "person", target: "person" });
  });

  it("defaults to left-to-right direction and threads it onto node data", () => {
    const { nodes } = buildOntologyGraph([entity("project")], []);

    expect(nodes[0]?.data.direction).toBe("LR");
  });

  it("uses the requested direction and node width", () => {
    const { nodes } = buildOntologyGraph([entity("project", ["title"]), entity("task")], [], {
      direction: "TB",
      nodeWidth: 220,
    });

    expect(nodes.every((node) => node.data.direction === "TB")).toBe(true);
    expect(nodes.every((node) => node.data.width === 220)).toBe(true);
  });

  it("assigns finite positions to every node", () => {
    const { nodes } = buildOntologyGraph(
      [entity("project", ["title", "status"]), entity("task", ["title"])],
      [link(1, "task", "project", "belongs_to")],
    );

    for (const node of nodes) {
      expect(Number.isFinite(node.position.x)).toBe(true);
      expect(Number.isFinite(node.position.y)).toBe(true);
    }
  });
});
