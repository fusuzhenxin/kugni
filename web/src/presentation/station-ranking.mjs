// Ranking values are calculated by the API; presentation only selects and sorts.
export function rankingFor(station, model = "") {
  const data = station.ranking || {};
  if (!model || model === "全部") return data;
  const key = String(model).trim().toLowerCase();
  if (data.byModel?.[key]) return data.byModel[key];
  const family =
    {
      openai: "GPT",
      gpt: "GPT",
      anthropic: "Claude",
      claude: "Claude",
      google: "Gemini",
    }[key] ||
    Object.keys(data.byFamily || {}).find((name) => name.toLowerCase() === key);
  return data.byFamily?.[family] || {};
}

export function rankingComparator(sort = "recommended", model = "") {
  const valid = (value) => typeof value === "number" && Number.isFinite(value);
  const descending = (value) => (valid(value) ? -value : Infinity);
  const ascending = (value) => (valid(value) ? value : Infinity);
  return (a, b) => {
    const keys = (station) => {
      const r = rankingFor(station, model);
      const score = descending(r.testScore),
        uptime = descending(r.availability),
        latency = ascending(r.latencyMs);
      const values =
        sort === "latency"
          ? [latency, score]
          : sort === "uptime"
            ? [uptime, score, latency]
            : sort === "models"
              ? [descending(station.modelCount)]
              : sort === "score" ||
                  (sort === "recommended" && model && model !== "全部")
                ? [score, uptime, latency]
                : [descending(r.composite), score, uptime, latency];
      return [
        ...values,
        ascending(station.sortOrder),
        station.created || "",
        station.id,
      ];
    };
    const left = keys(a),
      right = keys(b);
    for (let i = 0; i < left.length; i++) {
      if (left[i] < right[i]) return -1;
      if (left[i] > right[i]) return 1;
    }
    return 0;
  };
}
