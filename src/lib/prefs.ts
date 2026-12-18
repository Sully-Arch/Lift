"use client";

import { useSyncExternalStore } from "react";

/**
 * Small on-device preferences (kept in localStorage, per device).
 * `hideOthersWhenDone`: once today's planned workout is finished, the Workout
 * tab stops listing your other workouts. On by default.
 */
const PREFS = {
  hideOthersWhenDone: { key: "lift-hide-others-when-done", default: true },
} as const;

export type PrefName = keyof typeof PREFS;
const EVENT = "lift-prefs";

export function getPref(name: PrefName): boolean {
  try {
    const raw = localStorage.getItem(PREFS[name].key);
    return raw === null ? PREFS[name].default : raw === "1";
  } catch {
    return PREFS[name].default;
  }
}

export function setPref(name: PrefName, value: boolean) {
  localStorage.setItem(PREFS[name].key, value ? "1" : "0");
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function usePref(name: PrefName): boolean {
  return useSyncExternalStore(
    subscribe,
    () => getPref(name),
    () => PREFS[name].default,
  );
}
