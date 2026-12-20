import { normalizeNotificationImageUrl } from "../../Notifications/notificationImage.js";

// Match the public URL rules used by push notifications. The Worker
// re-reads the saved document before deciding which campaigns can run.
export function publicImage(value) {
  try { return normalizeNotificationImageUrl(value); }
  catch { return ""; }
}
const active = g => g && String(g.active).toLowerCase() !== "false";
export function prepareGraphic(row, showcase) {
  const result = {...row};
  for (const name of ["url","suggestionImage","backgroundVideoUrl","Showcase_url"]) {
    if (typeof result[name] === "string") result[name] = result[name].trim();
  }
  // Video-only graphics need an image preview. Never turn a preview into a background automatically.
  if (active(result) && !result.suggestionImage && !result.Showcase_url && !result.url &&
      result.backgroundVideoUrl && publicImage(showcase)) result.suggestionImage = showcase.trim();
  return result;
}
export function availableGraphics(t) {
  const rows = Array.isArray(t.GraphicsLink) ? t.GraphicsLink.filter(active) : [];
  const sources = rows.filter(g => g.url || g.backgroundVideoUrl);
  const choices = sources.filter(g => publicImage(g.suggestionImage || g.Showcase_url || g.url));
  const block = t.Active !== true || t.Launched !== true
    ? "Set Active and Show in Status before notifying customers."
    : !["General","MLM"].includes(t.MainType) || !t.SelectType || (t.MainType === "MLM" && !t.Company)
    ? "Check the template type and company."
    : !rows.length ? "Add a Graphics Link and set it to Show."
    : !sources.length ? "Add a background image or video in Graphics Links. A showcase alone cannot open a design."
    : !choices.length ? "Use a public HTTPS suggestion image or background. A video needs an image preview."
    : "";
  return { choices, block };
}
