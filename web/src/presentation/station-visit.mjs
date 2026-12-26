// Keep ordinary official links available when a browser filters affiliate URLs.
export const stationVisitHref = (site) =>
  site.slug
    ? `/api/v1/public/stations/${encodeURIComponent(site.slug)}/visit/`
    : site.url;
