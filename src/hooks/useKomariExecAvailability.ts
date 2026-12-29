import { useSyncExternalStore } from "react";
import {
  getKomariExecAvailability,
  subscribeKomariExecAvailability,
  type KomariExecAvailability,
} from "@/services/komariExec";

const EMPTY_AVAILABILITY: KomariExecAvailability = {
  serverUnsupported: null,
  disabledClients: {},
};

/** 订阅远程执行可用性：服务端是否不支持 exec，以及哪些节点已确认禁用远程执行。 */
export function useKomariExecAvailability(): KomariExecAvailability {
  return useSyncExternalStore(
    subscribeKomariExecAvailability,
    getKomariExecAvailability,
    () => EMPTY_AVAILABILITY,
  );
}
