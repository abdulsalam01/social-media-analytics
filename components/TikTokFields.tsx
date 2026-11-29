import { useState } from "react";

const dailyLabels = {
  daily_likes: "Suka harian",
  daily_comments: "Komentar harian",
  daily_shares: "Bagikan harian",
} as const;

type Daily = Partial<Record<keyof typeof dailyLabels, number | null>>;
type Retention = { avg_watch_seconds?: number | null; completion_pct?: number | null };

function optionalNumber(form: FormData, key: string) {
  const value = form.get(key);
  return value === null || value === "" ? null : Number(value);
}

export function readDaily(form: FormData) {
  return {
    daily_likes: optionalNumber(form, "daily_likes"),
    daily_comments: optionalNumber(form, "daily_comments"),
    daily_shares: optionalNumber(form, "daily_shares"),
  };
}

export function readRetention(form: FormData, prefix = "") {
  const watch = optionalNumber(form, prefix + "watch");
  return {
    avg_watch_seconds: watch === null ? null : watch * (form.get(prefix + "unit") === "minutes" ? 60 : 1),
    completion_pct: optionalNumber(form, prefix + "completion"),
  };
}

export function DailyFields({ values = {} }: { values?: Daily }) {
  return <fieldset className="col-span-full grid gap-3 sm:grid-cols-3 rounded-xl bg-slate-50 p-4">
    <legend className="label">Interaksi harian TikTok</legend>
    {Object.entries(dailyLabels).map(([key, label]) => <label key={key} className="label">{label}
      <input type="number" min="0" step="1" name={key} defaultValue={values[key as keyof Daily] ?? ""} placeholder="Belum diisi" className="input mt-1" />
    </label>)}
  </fieldset>;
}

export function RetentionFields({ values = {}, prefix = "" }: { values?: Retention; prefix?: string }) {
  const [unit, setUnit] = useState("seconds");
  const [watch, setWatch] = useState(String(values.avg_watch_seconds ?? ""));
  function changeUnit(next: string) {
    if (watch !== "") setWatch(String(Number((Number(watch) * (next === "minutes" ? 1 / 60 : 60)).toPrecision(15))));
    setUnit(next);
  }
  return <fieldset className="col-span-full grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
    <legend className="label px-1">Retensi video TikTok</legend>
    <div><label className="label" htmlFor={prefix + "watch"}>Waktu tonton rata-rata</label>
      <div className="flex gap-1"><input id={prefix + "watch"} name={prefix + "watch"} value={watch} onChange={event => setWatch(event.target.value)} type="number" step="any" min="0" placeholder="mis. 12,5" className="input min-w-0" />
      <select aria-label="Satuan waktu tonton" name={prefix + "unit"} value={unit} onChange={event => changeUnit(event.target.value)} className="input !w-auto"><option value="seconds">detik</option><option value="minutes">menit</option></select></div>
    </div>
    <label className="label">Menonton video secara utuh (%)
      <input type="number" min="0" max="100" step="any" name={prefix + "completion"} defaultValue={values.completion_pct ?? ""} placeholder="mis. 68,4" className="input mt-1" />
    </label>
  </fieldset>;
}
