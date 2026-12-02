import { useMemo, useState } from "react";
import type { PublicProduct } from "@bp/catalog-schema";
import { addSink } from "@bp/planner-core";
import { applyFilters, NO_FILTERS } from "../filters";
import { useBrandProducts } from "../brand";
import { usePlanStore } from "./store";
import { formatSize, useUnits } from "../units";

type Step = "stand" | "basin" | "tap";
const STEPS: [Step, string][] = [
  ["stand", "1 · Stand"],
  ["basin", "2 · Basin"],
  ["tap", "3 · Tap"],
];

const isStand = (p: PublicProduct) =>
  p.part === "pedestal" || p.part === "half-pedestal" || p.category === "vanity";
const isBasin = (p: PublicProduct) => p.category === "basin" && p.part === "main";
const isTap = (p: PublicProduct) =>
  p.category === "faucet" && p.originRule !== "hose-connection-handle-bottom";

function Card({
  p,
  on,
  onPick,
  none = "None",
}: {
  p: PublicProduct | null;
  on: boolean;
  onPick: () => void;
  none?: string;
}) {
  useUnits((u) => u.units); // redraw when feet / mm is switched
  return (
    <button
      onClick={onPick}
      title={p ? `${p.name} (${p.brand} ${p.code})` : none}
      className={`flex flex-col overflow-hidden rounded-md border text-left ${on ? "border-blue-500 ring-2 ring-blue-500" : "border-neutral-200 hover:border-blue-400"} bg-neutral-50`}
    >
      <div className="flex h-20 items-center justify-center bg-[#f4f4f2] p-1">
        {p?.photo ? (
          <img
            src={`/photos/${p.photo}`}
            alt=""
            loading="lazy"
            className="max-h-full max-w-full object-contain mix-blend-multiply"
          />
        ) : (
          <span className="px-1 text-center text-[11px] text-neutral-500">
            {p ? "No photo" : none}
          </span>
        )}
      </div>
      <div className="px-1.5 py-1">
        <div className="line-clamp-2 text-[11px] leading-tight font-medium">
          {p ? p.name : "None"}
        </div>
        {p && (
          <div className="text-[10px] text-neutral-500">
            {p.brand} · {formatSize([p.sizeMm.w, p.sizeMm.h])}
          </div>
        )}
      </div>
    </button>
  );
}

/**
 * Build a sink from pictures: pick a stand (pedestal / vanity / none), a basin and a tap.
 * It is added already fitted together and joined, so it moves as one unit.
 */
export function SinkBuilder({ onClose }: { onClose: () => void }) {
  const load = useBrandProducts();
  const [step, setStep] = useState<Step>("stand");
  const [text, setText] = useState("");
  const [stand, setStand] = useState<PublicProduct | null>(null);
  const [basin, setBasin] = useState<PublicProduct | null>(null);
  const [tap, setTap] = useState<PublicProduct | null>(null);

  const list = useMemo(() => {
    if (load.state !== "ok") return [];
    const f = step === "stand" ? isStand : step === "basin" ? isBasin : isTap;
    return applyFilters(load.list.filter(f), { ...NO_FILTERS, text });
  }, [load, step, text]);

  const pick = (p: PublicProduct | null) => {
    if (step === "stand") {
      setStand(p);
      setStep("basin");
    } else if (step === "basin") {
      setBasin(p);
      setStep("tap");
    } else setTap(tap?.id === p?.id ? null : p);
    setText("");
  };

  const add = () => {
    if (!basin) return;
    const st = usePlanStore.getState();
    const gid = crypto.randomUUID();
    const short = () => crypto.randomUUID().slice(0, 8);
    let ids: string[] = [];
    st.edit((p) => {
      const r = addSink(
        p,
        { stand: stand ?? undefined, basin, tap: tap ?? undefined },
        (role) => `${role}-${short()}`,
        gid,
      );
      ids = r.ids;
      return r.plan;
    });
    if (ids[0]) st.select(ids[0]);
    st.showNotice(
      "Sink added. Its parts are joined: drag or turn any part and the whole sink moves.",
    );
    onClose();
  };

  const chosen: Record<Step, PublicProduct | null> = { stand, basin, tap };

  return (
    <section className="rounded-lg border border-blue-500/50 bg-neutral-50 p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">🚰 Build a sink</h3>
        <button className="text-xs text-neutral-500 underline" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="mb-2 grid grid-cols-3 gap-1">
        {STEPS.map(([s, label]) => (
          <button
            key={s}
            onClick={() => setStep(s)}
            className={`rounded px-1.5 py-1 text-left text-[11px] ${step === s ? "bg-blue-600 text-white" : "bg-white hover:bg-neutral-100"}`}
          >
            <div className="font-semibold">{label}</div>
            <div className="truncate opacity-80">
              {chosen[s]?.name ?? (s === "basin" ? "choose" : "none")}
            </div>
          </button>
        ))}
      </div>
      <input
        className="mb-1.5 w-full rounded border border-neutral-300 px-2 py-1 text-sm"
        placeholder={`Search ${step === "stand" ? "pedestals and vanities" : step === "basin" ? "basins" : "taps"}…`}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="grid max-h-72 grid-cols-2 gap-1.5 overflow-y-auto">
        {step === "stand" && (
          <Card p={null} on={!stand} onPick={() => pick(null)} none="No stand (wall-hung basin)" />
        )}
        {step === "tap" && <Card p={null} on={!tap} onPick={() => setTap(null)} none="No tap" />}
        {list.map((p) => (
          <Card key={p.id} p={p} on={chosen[step]?.id === p.id} onPick={() => pick(p)} />
        ))}
      </div>
      {load.state === "ok" && !list.length && (
        <p className="mt-1 text-xs text-neutral-500">Nothing matches.</p>
      )}
      <button
        className="mt-2 w-full rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
        disabled={!basin}
        onClick={add}
      >
        {basin ? "Add this sink to the room" : "Choose a basin first"}
      </button>
      <p className="mt-1 text-[11px] text-neutral-500">
        Stand and tap are optional. The basin sits on the stand and the tap on the basin.
      </p>
    </section>
  );
}
