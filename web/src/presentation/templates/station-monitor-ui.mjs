// A model-only source is useful even when it publishes no upstream groups.
export function stationMonitorView(snapshot, view = {}) {
  const groups =
    snapshot?.historyScope === "site-wide" ? [] : snapshot?.channels || [];
  const models = snapshot?.modelChannels || [];
  const summaries = models.filter(
    (row) => row.scope === "model-summary" || row.group === "全站型号汇总",
  );
  const modelRows = summaries.length ? summaries : models;
  const mode =
    !groups.length && modelRows.length
      ? "model"
      : view.monitorMode === "model" && modelRows.length
        ? "model"
        : "group";
  const items = (
    mode === "model"
      ? modelRows
      : groups.length
        ? groups
        : snapshot?.channels || []
  ).map((row) => ({
    ...row,
    monitorLabel:
      mode === "model"
        ? `${row.modelIds?.join(" / ") || row.name}${row.scope === "model-group" ? ` · ${row.group}` : ""}`
        : row.name || row.group,
  }));
  const selected = items.some(
    (row) => (row.id || row.name) === view.monitorChannel,
  )
    ? view.monitorChannel
    : "";
  const filtered = selected
    ? items.filter((row) => (row.id || row.name) === selected)
    : items;
  return {
    mode,
    items,
    filtered,
    selected,
    visible: view.monitorExpanded ? filtered : filtered.slice(0, 5),
    canSwitch: groups.length > 0 && modelRows.length > 0,
  };
}
