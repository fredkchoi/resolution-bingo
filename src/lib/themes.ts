/**
 * The colors people can pick, in the order they're shown. Each passes 4.5:1 with white text, and no two
 * look alike. Boards store the key, so a key can't be removed or renamed.
 */
export const THEME_COLORS: Record<string, { name: string; color: string }> = {
  raspberry: { name: "Raspberry", color: "#C7356F" },
  terracotta: { name: "Terracotta", color: "#B4472E" },
  ochre: { name: "Ochre", color: "#966A00" },
  olive: { name: "Olive", color: "#46560F" },
  forest: { name: "Forest", color: "#1F7A5C" },
  teal: { name: "Teal", color: "#0F6E82" },
  sky: { name: "Sky", color: "#1C74BC" },
  periwinkle: { name: "Periwinkle", color: "#3F51C4" },
  navy: { name: "Navy", color: "#1D3470" },
  plum: { name: "Plum", color: "#7A3E8C" },
  cocoa: { name: "Cocoa", color: "#6A4430" },
  charcoal: { name: "Charcoal", color: "#3A3D4A" },
};
export const themeColor = (theme: string | null | undefined) =>
  (THEME_COLORS[theme ?? ""] ?? THEME_COLORS.periwinkle).color;
