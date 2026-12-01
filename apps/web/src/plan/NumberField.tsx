import { useEffect, useState } from "react";

/**
 * A number box in mm that only commits on Enter or when you leave it, so typing "1800"
 * makes one undo step instead of four.
 */
export function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  step = 10,
  unit = "mm",
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  const [text, setText] = useState(String(Math.round(value)));
  useEffect(() => setText(String(Math.round(value))), [value]);
  const commit = () => {
    const n = Number(text);
    if (!Number.isFinite(n) || text.trim() === "") return setText(String(Math.round(value)));
    const v = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    if (v !== value) onCommit(v);
    setText(String(Math.round(v)));
  };
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className="text-neutral-600">{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number"
          inputMode="numeric"
          step={step}
          className="w-20 rounded border border-neutral-300 px-1.5 py-0.5 text-right"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setText(String(Math.round(value)));
          }}
        />
        <em className="w-6 text-xs text-neutral-400 not-italic">{unit}</em>
      </span>
    </label>
  );
}
