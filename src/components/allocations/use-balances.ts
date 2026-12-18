"use client";

import { useEffect, useState } from "react";
import { getJson } from "./api-client";
import type { BalanceJson, CollectionJson } from "./types";

export interface BalancesState {
  status: "idle" | "loading" | "ready" | "error";
  byEquipmentType: Record<string, BalanceJson>;
  message?: string;
}

const IDLE: BalancesState = { status: "idle", byEquipmentType: {} };

/**
 * Current balance for every equipment type at one base, read through the
 * inventory REST endpoint. Used only as a hint in forms: the server re-checks
 * availability inside the command transaction, so a stale hint can never
 * authorize an over-assignment or over-expenditure.
 */
export function useBalances(baseId: string | null): BalancesState {
  const [state, setState] = useState<BalancesState>(IDLE);

  useEffect(() => {
    if (!baseId) {
      setState(IDLE);
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading", byEquipmentType: {} });

    void (async () => {
      const result = await getJson<CollectionJson<BalanceJson>>(
        `/api/v1/inventory/balances?baseId=${encodeURIComponent(baseId)}&pageSize=100`,
        controller.signal,
      ).catch(() => null);
      if (controller.signal.aborted || result === null) return;
      if (result.ok) {
        const byEquipmentType: Record<string, BalanceJson> = {};
        for (const row of result.data.data) {
          byEquipmentType[row.equipmentTypeId] = row;
        }
        setState({ status: "ready", byEquipmentType });
      } else {
        setState({
          status: "error",
          byEquipmentType: {},
          message: result.error.message,
        });
      }
    })();

    return () => controller.abort();
  }, [baseId]);

  return state;
}
