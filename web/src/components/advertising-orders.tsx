"use client";
import type { Entity } from "@/lib/types";
import { adLabels } from "@/lib/advertising";
import {
  day,
  label,
  button,
  type Mode,
  type Values,
} from "@/lib/advertising-admin";
export function AdvertisingOrders({
  orders,
  orderFilter,
  setOrderFilter,
  can,
  open,
  plan,
  showStats,
}: {
  orders: Entity[];
  orderFilter: string;
  setOrderFilter: (v: string) => void;
  can: (k: "ad" | "order", action: string) => boolean;
  open: (mode: NonNullable<Mode>, values?: Values) => void;
  plan: (row: Entity) => void;
  showStats: (id: string, range?: { start: string; end: string }) => void;
}) {
  return (
    <>
      <div className="advert-toolbar">
        {can("order", "create") && (
          <button
            className="button small"
            onClick={() => open({ kind: "order" })}
          >
            ＋ 登记订单
          </button>
        )}
        {orderFilter && (
          <button className={button} onClick={() => setOrderFilter("")}>
            清除关联广告筛选
          </button>
        )}
        <span className="muted">
          订单、收退款和投放分开管理。收款后先预览，再明确执行。
        </span>
      </div>
      <div className="advert-table-scroll">
        <table className="advert-table">
          <thead>
            <tr>
              {[
                "订单 / 广告主",
                "位置 / 档期",
                "金额",
                "状态",
                "关联投放",
                "操作",
              ].map((v) => (
                <th key={v}>{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {orders
              .filter((o) => !orderFilter || o.campaignId === orderFilter)
              .map((row) => (
                <tr key={row.id}>
                  <td>
                    <b>{row.name}</b>
                    <small>
                      {label(row.advertiser)} · {label(row.contact)}
                    </small>
                  </td>
                  <td>
                    {adLabels[label(row.placement)] || label(row.placement)}
                    <small>
                      {label(row.start)} → {label(row.end)}
                    </small>
                  </td>
                  <td>
                    ¥{label(row.amount)}
                    <small>已退 ¥{Number(row.refundedCents || 0) / 100}</small>
                  </td>
                  <td>{row.status}</td>
                  <td>
                    {label(row.campaignName) || "尚未执行"}
                    <small>{label(row.campaignState)}</small>
                  </td>
                  <td>
                    <div className="advert-row-actions">
                      <button
                        onClick={() =>
                          open({ kind: "order", row, readonly: true })
                        }
                      >
                        详情
                      </button>
                      {can("order", "edit") && row.status === "待付款" && (
                        <button onClick={() => open({ kind: "order", row })}>
                          编辑
                        </button>
                      )}
                      {can("order", "confirmPayment") &&
                        row.status === "待付款" && (
                          <button
                            onClick={() =>
                              open(
                                { kind: "action", action: "receipt", row },
                                {},
                              )
                            }
                          >
                            登记收款
                          </button>
                        )}
                      {can("order", "apply") &&
                        row.status === "已支付" &&
                        !row.appliedAt && (
                          <button onClick={() => plan(row)}>
                            预览投放安排
                          </button>
                        )}
                      {can("order", "refund") &&
                        ["已支付", "部分退款"].includes(row.status) && (
                          <button
                            onClick={() =>
                              open(
                                { kind: "action", action: "refund", row },
                                {},
                              )
                            }
                          >
                            退款
                          </button>
                        )}
                      {can("order", "renew") &&
                        ["已支付", "部分退款"].includes(row.status) && (
                          <button
                            onClick={() =>
                              open(
                                { kind: "action", action: "renew", row },
                                {
                                  start: row.end || day(),
                                  end: day(30),
                                  amount: row.amount,
                                },
                              )
                            }
                          >
                            续费
                          </button>
                        )}
                      {can("order", "cancel") && row.status === "待付款" && (
                        <button
                          onClick={() =>
                            open({ kind: "action", action: "cancel", row }, {})
                          }
                        >
                          取消
                        </button>
                      )}
                      {!!row.campaignId && (
                        <button
                          onClick={() =>
                            showStats(label(row.campaignId), {
                              start: label(row.start),
                              end: label(row.end),
                            })
                          }
                        >
                          效果报告
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            {!orders.length && (
              <tr>
                <td colSpan={6}>暂无订单</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
