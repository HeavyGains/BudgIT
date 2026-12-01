"use client";

import { Icon } from "@/components/Icon";
import {
  setPrivacy,
  setTheme,
  usePrivacy,
  useTheme,
  type ThemePref,
} from "@/lib/prefs";

const NEXT_THEME: Record<ThemePref, ThemePref> = {
  system: "light",
  light: "dark",
  dark: "system",
};

const THEME_LABEL: Record<ThemePref, string> = {
  system: "Theme: match device",
  light: "Theme: light",
  dark: "Theme: dark",
};

const THEME_ICON = { system: "monitor", light: "sun", dark: "moon" } as const;

/** Header buttons: privacy blur and a theme cycle (device, light, dark). */
export function PrefToggles() {
  const theme = useTheme();
  const privacy = usePrivacy();
  const hidden = privacy === "on";

  return (
    <div className="pref-toggles">
      <button
        type="button"
        className="icon-button"
        aria-pressed={hidden}
        aria-label={hidden ? "Show amounts" : "Hide amounts"}
        title={hidden ? "Show amounts" : "Hide amounts"}
        onClick={() => setPrivacy(hidden ? "off" : "on")}
      >
        <Icon name={hidden ? "eyeOff" : "eye"} />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={`${THEME_LABEL[theme]}. Change theme`}
        title={THEME_LABEL[theme]}
        onClick={() => setTheme(NEXT_THEME[theme])}
      >
        <Icon name={THEME_ICON[theme]} />
      </button>
    </div>
  );
}

/** Settings screen control: pick the theme directly. */
export function ThemePicker() {
  const theme = useTheme();
  const options: { value: ThemePref; label: string }[] = [
    { value: "system", label: "Match device" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ];
  return (
    <fieldset className="segmented">
      <legend className="visually-hidden">Theme</legend>
      {options.map((option) => (
        <label key={option.value} className="segment">
          <input
            type="radio"
            name="theme"
            value={option.value}
            checked={theme === option.value}
            onChange={() => setTheme(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** Settings screen control: privacy blur on or off. */
export function PrivacySwitch() {
  const privacy = usePrivacy();
  const on = privacy === "on";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="switch"
      onClick={() => setPrivacy(on ? "off" : "on")}
    >
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
      <span>{on ? "Amounts hidden" : "Amounts shown"}</span>
    </button>
  );
}
