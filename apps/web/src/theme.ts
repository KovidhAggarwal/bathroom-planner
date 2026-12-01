import { create } from "zustand";

/**
 * Dark (default) or light look. Dark is easier on the eyes for long shop sessions.
 * The whole UI follows by swapping Tailwind's colour variables (see index.css); the 3D scenes
 * read `sceneColors` below.
 */
interface Theme {
  dark: boolean;
  toggle: () => void;
}

const KEY = "bp.theme";
const apply = (dark: boolean) => document.documentElement.classList.toggle("dark", dark);

const initial = typeof localStorage === "undefined" ? true : localStorage.getItem(KEY) !== "light";
if (typeof document !== "undefined") apply(initial);

export const useTheme = create<Theme>((set, get) => ({
  dark: initial,
  toggle: () => {
    const dark = !get().dark;
    localStorage.setItem(KEY, dark ? "dark" : "light");
    apply(dark);
    set({ dark });
  },
}));

/** Colours for the 3D views: soft, not glaring. */
export function sceneColors(dark: boolean) {
  return dark
    ? {
        background: "#25272b",
        wall: "#b8b2a7", // warm stone grey, not white
        floor: "#6e6b65",
        hemi: 0.7,
        sun: 0.85,
        lamp: 0.9,
      }
    : {
        background: "#d9d9d5",
        wall: "#dcd7cf",
        floor: "#c9c5bd",
        hemi: 0.85,
        sun: 1.0,
        lamp: 1.0,
      };
}
