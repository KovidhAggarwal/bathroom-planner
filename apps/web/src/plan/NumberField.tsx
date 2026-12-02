import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { fromFeetInches, toFeetInches, useUnits } from "../units";

/**
 * A length box (stored in mm) that only commits on Enter or when you leave it, so typing "1800"
 * makes one undo step instead of four. In feet mode it shows two boxes: feet and inches.
 */
export function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  step = 10,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const units = useUnits((s) => s.units);
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className="text-neutral-600">{label}</span>
      {units === "mm" ? (
        <MmBox value={value} onCommit={onCommit} min={min} max={max} step={step} />
      ) : (
        <FeetBox value={value} onCommit={onCommit} min={min} max={max} />
      )}
    </label>
  );
}

type BoxProps = {
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
};

const clamp = (v: number, min?: number, max?: number) =>
  Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));

const box = "rounded border border-neutral-300 px-1.5 py-0.5 text-right";
const unitCls = "text-xs text-neutral-400 not-italic";

function MmBox({ value, onCommit, min, max, step }: BoxProps) {
  const [text, setText] = useState(String(Math.round(value)));
  useEffect(() => setText(String(Math.round(value))), [value]);
  const commit = () => {
    const n = Number(text);
    if (!Number.isFinite(n) || text.trim() === "") return setText(String(Math.round(value)));
    const v = clamp(n, min, max);
    if (v !== value) onCommit(v);
    setText(String(Math.round(v)));
  };
  return (
    <span className="flex items-center gap-1">
      <input
        type="number"
        inputMode="numeric"
        step={step}
        className={`w-20 ${box}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setText(String(Math.round(value)));
        }}
      />
      <em className={`w-6 ${unitCls}`}>mm</em>
    </span>
  );
}

const shown = (mm: number) => {
  const { ft, inch } = toFeetInches(mm);
  return { ft: String(mm < 0 ? -ft : ft), inch: String(inch) };
};

function FeetBox({ value, onCommit, min, max }: BoxProps) {
  const [t, setT] = useState(() => shown(value));
  useEffect(() => setT(shown(value)), [value]);
  const group = useRef<HTMLSpanElement>(null);

  const commit = () => {
    const blankFt = t.ft.trim() === "";
    const blankIn = t.inch.trim() === "";
    const ft = blankFt ? 0 : Number(t.ft);
    const inch = blankIn ? 0 : Number(t.inch);
    if (!Number.isFinite(ft) || !Number.isFinite(inch) || (blankFt && blankIn))
      return setT(shown(value));
    const sign = ft < 0 ? -1 : 1;
    const v = Math.round(clamp(sign * fromFeetInches(Math.abs(ft), inch), min, max));
    // mm are shown to the nearest ½ inch: only change the design if the shown size changed
    const a = shown(v);
    const b = shown(value);
    if (a.ft !== b.ft || a.inch !== b.inch) onCommit(v);
    setT(a);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") setT(shown(value));
  };

  return (
    <span
      ref={group}
      className="flex items-center gap-1"
      // commit once, when focus leaves both boxes (going from feet to inches is not leaving)
      onBlur={(e) => {
        if (!group.current?.contains(e.relatedTarget as Node | null)) commit();
      }}
    >
      <input
        type="number"
        inputMode="numeric"
        step={1}
        aria-label="feet"
        className={`w-12 ${box}`}
        value={t.ft}
        onChange={(e) => setT({ ...t, ft: e.target.value })}
        onKeyDown={keys}
      />
      <em className={unitCls}>ft</em>
      <input
        type="number"
        inputMode="decimal"
        step={0.5}
        min={0}
        aria-label="inches"
        className={`w-16 ${box}`}
        value={t.inch}
        onChange={(e) => setT({ ...t, inch: e.target.value })}
        onKeyDown={keys}
      />
      <em className={unitCls}>in</em>
    </span>
  );
}
