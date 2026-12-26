"use client";
import { useState } from "react";
import { WorkspaceSelect } from "./workspace-select";

export function OutputTokenLimit({
  id,
  label,
  value,
  inherit,
  onChange,
}: {
  id: string;
  label: string;
  value: unknown;
  inherit?: boolean;
  onChange: (value: number | string) => void;
}) {
  const [mode, setMode] = useState(
    value === 0 || value === "0"
      ? "unlimited"
      : value == null || value === ""
        ? inherit
          ? "inherit"
          : "unlimited"
        : "custom",
  );
  return (
    <div className="output-token-control">
      <WorkspaceSelect
        id={id}
        label={label}
        value={mode}
        onChange={(next) => {
          setMode(next);
          onChange(
            next === "inherit"
              ? ""
              : next === "unlimited"
                ? 0
                : Number(value) > 0
                  ? Number(value)
                  : 10000,
          );
        }}
        options={[
          ...(inherit ? [{ value: "inherit", label: "继承默认" }] : []),
          { value: "unlimited", label: "无上限" },
          { value: "custom", label: "自定义上限" },
        ]}
      />
      {mode === "custom" && (
        <input
          type="number"
          aria-label={label + "（自定义数量）"}
          min={16}
          step={1}
          value={String(value ?? "")}
          onChange={(e) =>
            onChange(e.target.value === "" ? "" : Number(e.target.value))
          }
          style={{ marginTop: 8 }}
        />
      )}
    </div>
  );
}
