"use client";
import { useRef, useState } from "react";
import { send } from "@/lib/client-api";
import type { Entity, Module } from "@/lib/types";
import { rewardCard } from "@/presentation/reward-card.mjs";
import { AnnouncementCard, type Announcement } from "./announcement-card";
import { ContentImageUpload } from "./content-image-upload";
import { WorkspaceSelect } from "./workspace-select";
import { WorkspaceDatePicker } from "./workspace-date-picker";
import { ErrorMessage, Icon } from "./ui";

type Values = Record<string, unknown>;
type EditorProps = {
  values: Values;
  setValues: React.Dispatch<React.SetStateAction<Values>>;
  disabled?: boolean;
};

function Field({
  label,
  name,
  type = "text",
  values,
  setValues,
  options,
  hint,
  disabled = false,
  step = 1,
  max,
}: EditorProps & {
  label: string;
  name: string;
  type?: string;
  options?: string[];
  hint?: string;
  step?: number;
  max?: number;
}) {
  const value = values[name];
  const set = (next: unknown) => setValues((old) => ({ ...old, [name]: next }));
  return (
    <div
      className={`content-field ${type === "textarea" ? "content-full" : ""}`}
    >
      <label htmlFor={`content-${name}`}>{label}</label>
      {options ? (
        <WorkspaceSelect
          id={`content-${name}`}
          label={label}
          value={String(value ?? options[0])}
          options={options.map((s) => ({ value: s, label: s }))}
          onChange={set}
          disabled={disabled}
        />
      ) : type === "date" || type === "time" ? (
        <WorkspaceDatePicker
          id={`content-${name}`}
          label={label}
          kind={type}
          value={String(value ?? "")}
          disabled={disabled}
          onChange={set}
        />
      ) : type === "textarea" ? (
        <textarea
          id={`content-${name}`}
          rows={name === "body" ? 7 : name === "codes" ? 6 : 3}
          value={String(value ?? "")}
          disabled={disabled}
          maxLength={name === "codes" ? 100100 : 5000}
          spellCheck={name === "codes" ? false : undefined}
          autoComplete={name === "codes" ? "off" : undefined}
          onChange={(e) => set(e.target.value)}
        />
      ) : (
        <input
          id={`content-${name}`}
          type={type}
          value={String(value ?? "")}
          disabled={disabled}
          min={type === "number" ? 0 : undefined}
          max={max}
          step={type === "number" ? step : undefined}
          maxLength={type === "text" ? 1000 : undefined}
          onChange={(e) =>
            set(
              type === "number" && e.target.value !== ""
                ? Number(e.target.value)
                : e.target.value,
            )
          }
        />
      )}
      {hint && <small>{hint}</small>}
    </div>
  );
}

export function RewardEditor({
  values,
  setValues,
  disabled,
  canImport,
}: EditorProps & { canImport: boolean }) {
  const f = { values, setValues, disabled };
  const automatic = values.deliveryMode === "自动发码";
  const newCodes = String(values.codes || "")
    .split(/\r?\n/)
    .filter((s) => s.trim()).length;
  const stock = automatic
    ? Math.floor(
        (Number(values.availableCodes || 0) + newCodes) /
          Math.max(1, Number(values.codesPerRedemption || 1)),
      )
    : Number(values.stock || 0);
  const preview = {
    ...values,
    stock,
    name: values.name || "奖品名称",
    available: true,
  };
  return (
    <div className="content-editor-layout reward-editor-layout">
      <div className="content-editor-fields">
        <section>
          <h3>
            <Icon name="gift" size={18} />
            奖品展示
          </h3>
          <div className="content-field-grid">
            <Field {...f} label="奖品名称" name="name" />
            <Field
              {...f}
              label="奖品编号"
              name="slug"
              hint="选填，小写英文、数字和连字符"
            />
            <Field {...f} label="品牌" name="brand" />
            <Field {...f} label="角标" name="badge" />
            <Field {...f} label="奖品说明" name="description" type="textarea" />
            <ContentImageUpload
              label="奖品图标"
              value={String(values.icon || "")}
              disabled={disabled}
              onChange={(icon) => setValues((v) => ({ ...v, icon }))}
            />
            <ContentImageUpload
              label="宣传图（选填）"
              value={String(values.image || "")}
              disabled={disabled}
              onChange={(image) => setValues((v) => ({ ...v, image }))}
            />
          </div>
        </section>
        <section>
          <h3>
            <Icon name="coins" size={18} />
            兑换规则
          </h3>
          <div className="content-field-grid">
            <Field {...f} label="所需积分" name="cost" type="number" />
            <Field
              {...f}
              label="每人总限兑"
              name="perUserLimit"
              type="number"
              hint="0 或留空为不限"
            />
            <Field
              {...f}
              label="每人每日限兑"
              name="dailyLimit"
              type="number"
            />
            <Field
              {...f}
              label="上架状态"
              name="status"
              options={["停用", "启用"]}
            />
            <Field
              {...f}
              label="发放方式"
              name="deliveryMode"
              options={["人工发放", "自动发码"]}
            />
            {!automatic && (
              <>
                <Field
                  {...f}
                  label="库存方式"
                  name="stockMode"
                  options={["限量", "不限量"]}
                />
                {values.stockMode !== "不限量" && (
                  <Field {...f} label="可兑换份数" name="stock" type="number" />
                )}
              </>
            )}
            <Field {...f} label="兑换截止日期" name="end" type="date" />
            <Field {...f} label="截止说明" name="deadlineNote" />
            <Field
              {...f}
              label="兑换后显示的地址"
              name="redemptionUrl"
              hint="站内路径或 HTTPS 地址，仅兑换者可见"
            />
            <Field
              {...f}
              label="兑换后使用说明"
              name="instructions"
              type="textarea"
            />
          </div>
        </section>
        {automatic && (
          <section>
            <h3>
              <Icon name="lock" size={18} />
              兑换码库存
            </h3>
            <div className="content-field-grid">
              <Field
                {...f}
                label="每次发放兑换码数量"
                name="codesPerRedemption"
                type="number"
                max={20}
                hint="一次兑换扣一份积分，并发放 1–20 枚兑换码"
              />
              <div className="content-inventory">
                <strong>
                  {Number(values.availableCodes || 0)}{" "}
                  <small>枚已入库可用码</small>
                </strong>
                <span>
                  {stock} 份可兑换
                  {newCodes ? `（含待导入 ${newCodes} 枚）` : ""}
                </span>
              </div>
              {canImport ? (
                <>
                  <Field
                    {...f}
                    label="追加兑换码"
                    name="codes"
                    type="textarea"
                    hint="每行一枚，最多100枚；已有兑换码不会显示或被覆盖。保存后加密入库，重复码整批拒绝。"
                  />
                  <Field
                    {...f}
                    label="本批兑换码到期日"
                    name="codeExpires"
                    type="date"
                  />
                </>
              ) : (
                <p className="muted">当前角色无兑换码导入权限。</p>
              )}
            </div>
          </section>
        )}
      </div>
      <aside className="content-preview-panel">
        <div className="content-preview-heading">
          <strong>
            <Icon name="gift" size={17} />
            前台奖品卡片
          </strong>
          <span>实时预览</span>
        </div>
        <div
          dangerouslySetInnerHTML={{
            __html: rewardCard(preview, { preview: true }),
          }}
        />
        <p>
          预览随左侧内容更新，保存后才会更新前台。兑换地址、使用说明和兑换码仅在兑换成功后向本人显示。
        </p>
      </aside>
    </div>
  );
}

export function AnnouncementSettings({
  record,
  module,
  onSaved,
}: {
  record: Entity;
  module: Module;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<Values>({ ...record });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const preview = useRef<HTMLDialogElement>(null);
  const disabled = !module.actions.includes("edit") || busy;
  const f = { values, setValues, disabled };
  const card = values as Announcement;
  return (
    <form
      className="announcement-settings"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError("");
        setMessage("");
        try {
          const clean = Object.fromEntries(
            module.fields.map((field) => [field.key, values[field.key] ?? ""]),
          );
          const saved = await send<Entity>(
            `/admin/records/site-announcement/${record.id}/`,
            { values: { ...clean, version: values.version } },
            "PATCH",
          );
          setValues({ ...saved });
          setMessage("公告已保存，前台按开关、有效期和频率设置展示。");
          await onSaved();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="content-editor-layout announcement-editor-layout">
        <div className="content-editor-fields">
          <section>
            <div className="content-section-heading">
              <h3>
                <Icon name="bell" size={18} />
                公告内容
              </h3>
              <label className="content-switch">
                <input
                  type="checkbox"
                  aria-label="启用弹窗公告"
                  checked={values.status === "启用"}
                  disabled={disabled}
                  onChange={(e) =>
                    setValues((v) => ({
                      ...v,
                      status: e.target.checked ? "启用" : "停用",
                    }))
                  }
                />
                <span>{values.status === "启用" ? "已启用" : "已关闭"}</span>
              </label>
            </div>
            <div className="content-field-grid">
              <Field {...f} label="公告标题" name="name" />
              <Field {...f} label="显示日期" name="date" type="date" />
              <Field {...f} label="公告正文" name="body" type="textarea" />
              <ContentImageUpload
                label="公告图标"
                value={String(values.icon || "")}
                disabled={disabled}
                onChange={(icon) => setValues((v) => ({ ...v, icon }))}
              />
              <Field
                {...f}
                label="主题色"
                name="theme"
                options={["品牌蓝", "暖橙", "清新青"]}
              />
              <Field {...f} label="按钮文字" name="buttonText" />
              <Field
                {...f}
                label="按钮链接"
                name="buttonUrl"
                hint="例如 /account/points/；按钮文字和链接可同时留空"
              />
            </div>
          </section>
          <section>
            <h3>
              <Icon name="clock" size={18} />
              弹出规则
            </h3>
            <div className="content-field-grid">
              <Field
                {...f}
                label="进入页面后延迟（秒）"
                name="delaySeconds"
                type="number"
                step={0.5}
                max={300}
              />
              <Field
                {...f}
                label="重复弹出规则"
                name="repeatMode"
                options={[
                  "同一版本仅一次",
                  "每次浏览会话",
                  "每隔一段时间",
                  "每次进入页面",
                ]}
              />
              {values.repeatMode === "每隔一段时间" && (
                <Field
                  {...f}
                  label="重复间隔（小时）"
                  name="repeatHours"
                  type="number"
                  step={0.25}
                />
              )}
              <Field
                {...f}
                label="展示页面"
                name="scope"
                options={["全部公开页面", "仅首页", "首页和积分中心"]}
              />
              <Field {...f} label="开始日期" name="start" type="date" />
              <Field {...f} label="结束日期" name="end" type="date" />
            </div>
            <p className="content-editor-note">
              同一版本关闭后按规则记忆；标题、正文、图标或按钮内容更新后，会作为新版重新展示。仅记录在当前浏览器，不影响其他访客。
            </p>
          </section>
          <ErrorMessage error={error} />
          {message && (
            <p className="content-save-message" role="status">
              {message}
            </p>
          )}
          {module.actions.includes("edit") && (
            <button className="button" type="submit" disabled={busy}>
              <Icon name="check" size={17} />
              {busy ? "保存中…" : "保存公告"}
            </button>
          )}
        </div>
        <aside className="content-preview-panel">
          <div className="content-preview-heading">
            <strong>前台弹窗预览</strong>
            <span>{values.status === "启用" ? "已启用" : "已关闭"}</span>
          </div>
          <div className="announcement-preview-stage">
            <AnnouncementCard value={card} preview />
          </div>
          <button
            className="button secondary"
            type="button"
            onClick={() => preview.current?.showModal()}
          >
            在弹窗中预览
          </button>
          {values.buttonUrl ? (
            <p>按钮跳转：{String(values.buttonUrl)}</p>
          ) : null}
        </aside>
      </div>
      <dialog
        className="content-preview-dialog"
        aria-label="公告弹窗预览"
        ref={preview}
        onClick={(e) => {
          if (e.target === preview.current) preview.current.close();
        }}
      >
        <AnnouncementCard
          value={card}
          preview
          onDismiss={() => preview.current?.close()}
        />
      </dialog>
    </form>
  );
}
