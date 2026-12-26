export type AdPosition = "home_sponsor" | "rank_top" | "sponsor" | "list_header" | "list_top" | "footer";
export const adLabels: Record<string, string> = {
  home_sponsor: "首页宣传横幅",
  rank_top: "榜首广告位",
  sponsor: "全站角标",
  list_header: "列表标题旁",
  list_top: "列表顶部",
  footer: "全站页脚",
  list_footer: "列表顶部＋全站页脚",
  full: "全站角标＋列表顶部＋全站页脚",
};
export function adPositions(value: string): AdPosition[] {
  return value === "full"
    ? ["sponsor", "list_top", "footer"]
    : value === "list_footer"
      ? ["list_top", "footer"]
      : [value as AdPosition];
}
export interface Advertisement {
  id: string;
  name: string;
  placement: string;
  description?: string;
  body?: string;
  creative?: string;
  target: string;
  start: string;
  end: string;
  stationId?: string;
}
export interface AdConfiguration {
  homeSponsor?: Advertisement[];
  rankTop: Advertisement[];
  sponsor: Advertisement[];
  listHeader: Advertisement[];
  listTop: Advertisement[];
  footer: Advertisement[];
  nextChangeAt?: string | null;
}
export const emptyAds: AdConfiguration = {
  homeSponsor: [],
  rankTop: [],
  sponsor: [],
  listHeader: [],
  listTop: [],
  footer: [],
};
export function showsListTopAds(path: string) {
  const route = path.replace(/^\/en(?=\/|$)/, "").replace(/\/+$/, "") || "/";
  return (
    route === "/stations" ||
    route.startsWith("/stations/categories/") ||
    route === "/categories" ||
    route.startsWith("/categories/")
  );
}
export function adIdentity() {
  let visitor = localStorage.getItem("kugni.visitor");
  if (!visitor) {
    visitor = crypto.randomUUID();
    localStorage.setItem("kugni.visitor", visitor);
  }
  return visitor;
}
export function adHref(
  ad: Advertisement,
  position: AdPosition,
  path: string,
  visit: string,
  visitor: string,
) {
  return (
    `/go/${encodeURIComponent(ad.id)}/?` +
    new URLSearchParams({ position, path, visit, visitor })
  );
}
