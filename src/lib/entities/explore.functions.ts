import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";

import { requireAuthFnMiddleware } from "#/lib/auth/middleware.ts";
import { getEntityWithColumns, listEntities } from "#/lib/ontology/entities.ts";
import { listLinks } from "#/lib/ontology/links.ts";
import { listRows } from "#/lib/ontology/rows.ts";

export const loadEntitiesIndex = createServerFn({ method: "GET" })
  .middleware([requireAuthFnMiddleware])
  .handler(async () => {
    const [entities, links] = await Promise.all([listEntities(), listLinks()]);

    const linkCountByEntity: Record<string, number> = {};
    for (const link of links) {
      if (link.source) {
        linkCountByEntity[link.source] = (linkCountByEntity[link.source] ?? 0) + 1;
      }
      if (link.target) {
        linkCountByEntity[link.target] = (linkCountByEntity[link.target] ?? 0) + 1;
      }
    }

    return { entities, linkCountByEntity };
  });

export const loadEntityDetail = createServerFn({ method: "GET" })
  .middleware([requireAuthFnMiddleware])
  .validator((data: { entity: string }) => data)
  .handler(async ({ data }) => {
    const entity = await getEntityWithColumns(data.entity);
    if (!entity) {
      throw notFound();
    }

    const [rows, links] = await Promise.all([
      listRows(data.entity, { sort: "id", order: "desc", limit: 100 }),
      listLinks(),
    ]);

    const entityLinks = links.filter(
      (link) => link.source === data.entity || link.target === data.entity,
    );

    return { entity, rows, entityLinks };
  });

export const loadEntityRow = createServerFn({ method: "GET" })
  .middleware([requireAuthFnMiddleware])
  .validator((data: { entity: string; rowId: string }) => data)
  .handler(async ({ data }) => {
    const rowId = Number.parseInt(data.rowId, 10);
    if (!Number.isFinite(rowId) || rowId <= 0) {
      throw notFound();
    }

    const entity = await getEntityWithColumns(data.entity);
    if (!entity) {
      throw notFound();
    }

    const [rows, links] = await Promise.all([
      listRows(data.entity, { filters: { id: rowId }, limit: 1 }),
      listLinks(),
    ]);

    const row = rows[0];
    if (!row) {
      throw notFound();
    }

    const outgoingLinks = links.filter((link) => link.source === data.entity);

    return { entity, row, outgoingLinks };
  });
