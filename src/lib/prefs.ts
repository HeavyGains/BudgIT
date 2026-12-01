"use client";

import { useSyncExternalStore } from "react";

/**
 * Small per-device preferences kept in localStorage: the colour theme and
 * the privacy blur. The inline script in the root layout applies them to
 * <html> before first paint, so the page never flashes the wrong theme.
 */

export type ThemePref = "system" | "light" | "dark";
export type PrivacyPref = "off" | "on";

import { PRIVACY_KEY, THEME_KEY } from "@/lib/prefs-boot";

const EVENT = "budgit:prefs";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private windows can block storage; the choice still applies until reload.
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getTheme(): ThemePref {
  const value = read(THEME_KEY);
  return value === "light" || value === "dark" ? value : "system";
}

function getPrivacy(): PrivacyPref {
  return read(PRIVACY_KEY) === "on" ? "on" : "off";
}

export function setTheme(theme: ThemePref) {
  write(THEME_KEY, theme);
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  window.dispatchEvent(new Event(EVENT));
}

export function setPrivacy(privacy: PrivacyPref) {
  write(PRIVACY_KEY, privacy);
  document.documentElement.setAttribute("data-privacy", privacy);
  window.dispatchEvent(new Event(EVENT));
}

export function useTheme(): ThemePref {
  return useSyncExternalStore(subscribe, getTheme, () => "system");
}

export function usePrivacy(): PrivacyPref {
  return useSyncExternalStore(subscribe, getPrivacy, () => "off");
}

