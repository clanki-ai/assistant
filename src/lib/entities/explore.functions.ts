import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";

import { getEntityWithColumns, listEntities } from "#/lib/ontology/entities.ts";
import {
  getLinkCountsByEntity,
  listLinksForEntity,
  listOutgoingLinksForEntity,
} from "#/lib/ontology/links.ts";
import { listRows } from "#/lib/ontology/rows.ts";

export const loadEntitiesIndex = createServerFn({ method: "GET" }).handler(async () => {
  const [entities, linkCountByEntity] = await Promise.all([listEntities(), getLinkCountsByEntity()]);

  return { entities, linkCountByEntity };
});

export const loadEntityDetail = createServerFn({ method: "GET" })
  .validator((data: { entity: string }) => data)
  .handler(async ({ data }) => {
    const entity = await getEntityWithColumns(data.entity);
    if (!entity) {
      throw notFound();
    }

    const [rows, entityLinks] = await Promise.all([
      listRows(data.entity, { sort: "id", order: "desc", limit: 100 }),
      listLinksForEntity(data.entity),
    ]);

    return { entity, rows, entityLinks };
  });

export const loadEntityRow = createServerFn({ method: "GET" })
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

    const [rows, outgoingLinks] = await Promise.all([
      listRows(data.entity, { filters: { id: rowId }, limit: 1 }),
      listOutgoingLinksForEntity(data.entity),
    ]);

    const row = rows.at(0);
    if (!row) {
      throw notFound();
    }

    return { entity, row, outgoingLinks };
  });
