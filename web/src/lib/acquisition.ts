/** Capture only campaign labels and a clean path, never arbitrary query values. */
export function acquisition(sessionId: string) {
  const key='kugni.acquisition';
  const old=JSON.parse(sessionStorage.getItem(key)||'null');
  if (old?.session===sessionId) return old.value;
  const q=new URLSearchParams(location.search);
  const clean=(s:string|null)=>s&&!/[\x00-\x1f\x7f]|https?:\/\/|sk-[A-Za-z0-9]|bearer\s|(?:token|password|secret|key)=|@/i.test(s)?s.slice(0,120):'';
  const value={utmSource:clean(q.get('utm_source')),utmMedium:clean(q.get('utm_medium')),utmCampaign:clean(q.get('utm_campaign')),utmContent:clean(q.get('utm_content')),entryPath:location.pathname};
  sessionStorage.setItem(key,JSON.stringify({session:sessionId,value}));
  return value;
}
