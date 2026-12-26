export const PAGE_SIZES = { stations: 20, models: 30 };

export function paginateItems(items, requested, pageSize) {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const value = Number(requested || 1);
  const page = Number.isFinite(value)
    ? Math.min(pages, Math.max(1, Math.trunc(value)))
    : 1;
  return {
    page,
    pages,
    total: items.length,
    rows: items.slice((page - 1) * pageSize, page * pageSize),
  };
}
