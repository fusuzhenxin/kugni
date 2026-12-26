const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const image = (url) =>
  typeof url === "string" && /^\/uploads\/[a-f0-9]{32}\.webp$/.test(url)
    ? url
    : "";
const gift =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="2"/><path d="M5 12v9h14v-9M12 8v13m0-13H8a3 3 0 1 1 4-3Zm0 0h4a3 3 0 1 0-4-3Z"/></svg>';

export function rewardCard(reward, options = {}) {
  const stock = Number(reward.stock || 0),
    count = Number(reward.codesPerRedemption || 1);
  const unlimited =
    reward.stockMode === "不限量" && reward.deliveryMode !== "自动发码";
  const available = reward.available ?? (unlimited || stock > 0);
  const label = options.label || "立即兑换";
  const thumbnail = image(reward.icon),
    cover = image(reward.image);
  return `<article class="reward-store-card">${cover ? `<img class="reward-store-cover" src="${esc(cover)}" alt="${esc(reward.name || "奖品宣传图")}" loading="lazy"/>` : ""}<div class="reward-store-content"><header><span class="reward-store-mark">${thumbnail ? `<img src="${esc(thumbnail)}" alt=""/>` : gift}</span><strong>${esc(reward.brand || "积分好礼")}</strong>${reward.badge ? `<span class="reward-store-badge">${esc(reward.badge)}</span>` : ""}</header><h3>${esc(reward.name || "奖品名称")}</h3><p>${esc(reward.description || "奖品说明将在这里展示。")}</p><div class="reward-store-conditions"><span>${unlimited ? "不限库存" : `剩余 ${Math.max(0, stock)} 份`}</span><span>${Number(reward.perUserLimit) > 0 ? `每人限兑 ${Number(reward.perUserLimit)} 份` : "每人总次数不限"}</span>${Number(reward.dailyLimit) > 0 && (!Number(reward.perUserLimit) || Number(reward.dailyLimit) < Number(reward.perUserLimit)) ? `<span>每日限兑 ${Number(reward.dailyLimit)} 份</span>` : ""}${reward.deliveryMode === "自动发码" ? `<span>每份含 ${count} 枚兑换码</span>` : ""}</div>${reward.end || reward.deadlineNote ? `<small class="reward-store-deadline">${reward.end ? `兑换截止 ${esc(reward.end)}` : ""}${reward.end && reward.deadlineNote ? " · " : ""}${esc(reward.deadlineNote || "")}</small>` : ""}<footer><strong>${esc(reward.cost || 0)}<small>积分</small></strong><button type="button" class="points-task-button" ${options.preview ? "" : `data-points-redeem="${esc(reward.id)}"`} ${options.preview || options.disabled || !available ? "disabled" : ""}>${esc(label)}</button></footer></div></article>`;
}
