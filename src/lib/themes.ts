/** Board colors. Each passes 4.5:1 with white text. */
export const THEME_COLORS: Record<string, { name: string; color: string }> = {
  periwinkle: { name: "Periwinkle", color: "#3F51C4" },
  terracotta: { name: "Terracotta", color: "#B4472E" },
  forest: { name: "Forest", color: "#1F7A5C" },
  plum: { name: "Plum", color: "#7A3E8C" },
  teal: { name: "Teal", color: "#0F6E82" },
  charcoal: { name: "Charcoal", color: "#3A3D4A" },
};
export const themeColor = (theme: string | null | undefined) =>
  (THEME_COLORS[theme ?? ""] ?? THEME_COLORS.periwinkle).color;
