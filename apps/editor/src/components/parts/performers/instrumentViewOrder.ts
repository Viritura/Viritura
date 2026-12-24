import { useState } from "react";
import type { Part } from "@viritura/core";
import { useDocumentStore, useDocumentStoreApi } from "../../../store/DocumentContext";

type Order = readonly string[];
interface DocumentOrder {
  generation: number;
  ids: Order;
}

// Keep the view order across Setup mounts without persisting it in the score or sharing it between documents.
const orderByDocument = new WeakMap<ReturnType<typeof useDocumentStoreApi>, DocumentOrder>();

export function useInstrumentViewOrder() {
  const store = useDocumentStoreApi();
  const generation = useDocumentStore((s) => s.documentGeneration);
  const [order, setOrder] = useState(() => orderByDocument.get(store));
  const ids = order?.generation === generation ? order.ids : [];

  function move(parts: readonly Part[], from: string, to: string, after: boolean) {
    const members = parts.flatMap((part) => (part.id ? [part.id] : []));
    if (from === to || !members.includes(from) || !members.includes(to)) return;
    const next = members.filter((id) => id !== from);
    next.splice(next.indexOf(to) + Number(after), 0, from);
    const entry = { generation, ids: [...ids.filter((id) => !members.includes(id)), ...next] };
    orderByDocument.set(store, entry);
    setOrder(entry);
  }

  function orderedParts(parts: Part[]): Part[] {
    const rank = new Map(ids.map((id, index) => [id, index]));
    return [...parts].sort((a, b) => (rank.get(a.id ?? "") ?? ids.length) - (rank.get(b.id ?? "") ?? ids.length));
  }

  return { move, orderedParts };
}
