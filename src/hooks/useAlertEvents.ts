import { useSyncExternalStore } from "react";
import {
  getAlertEventsSnapshot,
  getAlertNotificationEnabled,
  getAlertQuietHours,
  getAlertSoundEnabled,
  subscribeAlertCenter,
} from "@/services/alertCenter";

export function useAlertEvents() {
  return useSyncExternalStore(
    subscribeAlertCenter,
    getAlertEventsSnapshot,
    getAlertEventsSnapshot,
  );
}

export function useAlertNotificationEnabled() {
  return useSyncExternalStore(
    subscribeAlertCenter,
    getAlertNotificationEnabled,
    getAlertNotificationEnabled,
  );
}

export function useAlertSoundEnabled() {
  return useSyncExternalStore(
    subscribeAlertCenter,
    getAlertSoundEnabled,
    getAlertSoundEnabled,
  );
}

export function useAlertQuietHours() {
  return useSyncExternalStore(
    subscribeAlertCenter,
    getAlertQuietHours,
    getAlertQuietHours,
  );
}
