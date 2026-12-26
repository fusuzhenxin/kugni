// All report layouts use the same safe provider link and action colors.
export function stationAction(station, esc, buttonClass = "cr-button") {
  if (!station?.url) return "";
  try {
    const url = new URL(station.url);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return "";
  } catch {
    return "";
  }
  return `<a class="${buttonClass} report-station-action" href="${esc(station.url)}" target="_blank" rel="noopener noreferrer" title="${esc(station.name || "")}">前往中转站 ↗</a>`;
}
