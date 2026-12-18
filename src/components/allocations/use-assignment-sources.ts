"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getJson } from "./api-client";
import type {
  AssignmentSourceItem,
  AssignmentSummaryJson,
  CollectionJson,
} from "./types";

export interface AssignmentSourcesState {
  status: "idle" | "loading" | "ready" | "error";
  items: AssignmentSourceItem[];
  message?: string;
  reload: () => void;
}

interface AssignmentDetailJson {
  id: string;
  assignee: { name: string; serviceNumber: string };
  status: AssignmentSourceItem["assignmentStatus"];
  items: Array<{
    id: string;
    equipmentTypeId: string;
    assetId: string | null;
    quantity: number;
    returnedQty: number;
    expendedQty: number;
    outstandingQty: number;
  }>;
}

const PAGE_SIZE = 10;

/**
 * Outstanding assignment lines at one base, for the optional "expend from
 * assignment" source. Reads the assignment list (OPEN and PARTIALLY_RETURNED)
 * and then each detail through the REST API, so the picker never works from
 * stale server-module state. Bounded to the most recent assignments.
 */
export function useAssignmentSources(
  baseId: string | null,
): AssignmentSourcesState {
  const [state, setState] = useState<Omit<AssignmentSourcesState, "reload">>({
    status: "idle",
    items: [],
  });
  const inFlight = useRef<AbortController | null>(null);

  const load = useCallback((targetBaseId: string) => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setState({ status: "loading", items: [] });

    void (async () => {
      const listUrl = (status: string) =>
        `/api/v1/assignments?baseId=${encodeURIComponent(targetBaseId)}&status=${status}&pageSize=${PAGE_SIZE}&sort=assigned_at&order=desc`;

      const [open, partial] = await Promise.all([
        getJson<CollectionJson<AssignmentSummaryJson>>(
          listUrl("OPEN"),
          controller.signal,
        ),
        getJson<CollectionJson<AssignmentSummaryJson>>(
          listUrl("PARTIALLY_RETURNED"),
          controller.signal,
        ),
      ]).catch(() => [null, null] as const);

      if (controller.signal.aborted || open === null || partial === null)
        return;
      if (!open.ok || !partial.ok) {
        setState({
          status: "error",
          items: [],
          message: !open.ok
            ? open.error.message
            : !partial.ok
              ? partial.error.message
              : "Could not load assignments.",
        });
        return;
      }

      const summaries = [...open.data.data, ...partial.data.data];
      const details = await Promise.all(
        summaries.map((summary) =>
          getJson<AssignmentDetailJson>(
            `/api/v1/assignments/${encodeURIComponent(summary.id)}`,
            controller.signal,
          ).catch(() => null),
        ),
      );
      if (controller.signal.aborted) return;

      const items: AssignmentSourceItem[] = [];
      for (const detail of details) {
        if (!detail?.ok) continue;
        const assignment = detail.data;
        for (const item of assignment.items) {
          if (item.outstandingQty <= 0) continue;
          items.push({
            assignmentId: assignment.id,
            assignmentItemId: item.id,
            assigneeName: assignment.assignee.name,
            serviceNumber: assignment.assignee.serviceNumber,
            assignmentStatus: assignment.status,
            equipmentTypeId: item.equipmentTypeId,
            assetId: item.assetId,
            outstandingQty: item.outstandingQty,
          });
        }
      }
      setState({ status: "ready", items });
    })();
  }, []);

  useEffect(() => {
    if (!baseId) {
      inFlight.current?.abort();
      setState({ status: "idle", items: [] });
      return;
    }
    load(baseId);
    return () => inFlight.current?.abort();
  }, [baseId, load]);

  const reload = useCallback(() => {
    if (baseId) load(baseId);
  }, [baseId, load]);

  return { ...state, reload };
}
