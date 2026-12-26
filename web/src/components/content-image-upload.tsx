"use client";
import { useId, useState } from "react";
import { api } from "@/lib/client-api";
import { Icon } from "./ui";

export function ContentImageUpload({
  label,
  value,
  onChange,
  disabled = false,
  accept = "image/png,image/jpeg,image/webp",
  hint = "PNG、JPG、WebP，2 MB 以内",
  onBusyChange,
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  accept?: string;
  hint?: string;
  onBusyChange?: (busy: boolean) => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="content-image-field">
      <label htmlFor={id}>{label}</label>
      <label className="content-image-upload" htmlFor={id}>
        {value ? (
          <img src={value} alt={label} />
        ) : (
          <>
            <Icon name="plus" size={23} />
            <span>{busy ? "上传中…" : "上传图片"}</span>
          </>
        )}
        <input
          id={id}
          type="file"
          accept={accept}
          disabled={disabled || busy}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            setError("");
            if (file.size > 2000000) {
              setError("图片不能超过 2 MB");
              return;
            }
            setBusy(true);
            onBusyChange?.(true);
            try {
              const form = new FormData();
              form.append("file", file);
              const result = await api<{ url: string }>("/uploads/", {
                method: "POST",
                body: form,
              });
              onChange(result.url);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
              onBusyChange?.(false);
              event.target.value = "";
            }
          }}
        />
      </label>
      <small>{hint}</small>
      {value && !disabled && (
        <button
          type="button"
          className="text-link"
          onClick={() => onChange("")}
        >
          移除图片
        </button>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
