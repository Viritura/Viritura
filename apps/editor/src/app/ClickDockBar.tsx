import { useClickDockStore } from "../store/clickDockStore";

export function ClickDockBar({ bar }: { bar: "status" | "transport" }) {
  return useClickDockStore((state) => state[bar]);
}
