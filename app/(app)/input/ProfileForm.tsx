"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Save, Info, Flag } from "lucide-react";
import { saveProfileInsight } from "./actions";
import { useToast } from "@/components/Toast";
import type { Account } from "@/lib/db";
import { todayISO, cn, fmtNum } from "@/lib/utils";
import { DailyFields, readDaily } from "@/components/TikTokFields";
import FacebookDailyFields, { facebookDaily } from "@/components/FacebookDailyFields";
import DateField from "@/components/DateField";

export default function ProfileForm({ account }: { account: Account }) {
  const [date, setDate] = useState(todayISO());
  const [visit, setVisit] = useState("");
  const [reach, setReach] = useState("");
  const [delta, setDelta] = useState("");
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();

  const isTT = account.platform === "tiktok";
  const deltaNum = Number(delta || 0);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const metrics = isTT ? readDaily(new FormData(form)) : account.platform === "facebook" ? facebookDaily(new FormData(form)) : {};
    start(async () => {
      const res = await saveProfileInsight({
        ...metrics,
        account_id: account.id,
        date,
        visit_per_day: Number(visit || 0),
        reach_per_day: Number(reach || 0),
        new_followers: deltaNum,
      });
      if (!res.ok) return toast("error", res.error);
      toast("success", `Data ${date} tersimpan!`);
      setVisit("");
      setReach("");
      setDelta("");
      form.reset();
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-sm px-4 py-3 flex items-start gap-2">
        <Info className="w-4 h-4 mt-0.5 shrink-0" />
        <div>
          Buka {account.platform === "instagram" ? "Instagram → Insight → Overview" : account.platform === "facebook" ? "Meta Business Suite → Insight" : "TikTok → Analytics → Overview"} lalu catat angka harian dari tanggal yang dipilih.
        </div>
      </div>

      {account.initial_followers > 0 && (
        <div className="rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3 flex items-start gap-3">
          <Flag className="w-4 h-4 mt-0.5 shrink-0 text-brand-600" />
          <div>
            <div className="text-sm font-semibold text-brand-900">Baseline: {fmtNum(account.initial_followers)} followers</div>
            <p className="mt-0.5 text-xs leading-5 text-brand-700">
              Jika belum ada data profil sebelumnya, penambahan hari pertama dihitung dari baseline ini. Histori lama tidak diubah.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {isTT && <DailyFields />}
        <DateField
          label="Tanggal"
          value={date}
          onChange={setDate}
          required
          hint="Pilih tanggal (bukan ketik manual)."
        />
        <div className="sm:col-span-2">
          <label className="label">Penambahan / Pengurangan Follower Hari Ini</label>
          <input
            type="number"
            className="input"
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            placeholder="Contoh: 15 (nambah), -3 (kurang)"
          />
          <div className="hint">
            Isi angka <b>positif</b> jika followers bertambah, <b>negatif</b> jika berkurang.
            Total followers otomatis dihitung dari akumulasi harian.
            {deltaNum !== 0 && (
              <span className={cn(
                "ml-2 font-medium",
                deltaNum > 0 ? "text-emerald-600" : "text-red-600"
              )}>
                {deltaNum > 0 ? "+" : ""}{deltaNum} follower
              </span>
            )}
          </div>
        </div>
        <div>
          <label className="label">{isTT ? "Video Views Per Day" : account.platform === "facebook" ? "Kunjungan harian" : "Visit Per Day"}</label>
          <input type="number" min="0" className="input" value={visit} onChange={(e) => setVisit(e.target.value)} placeholder="0" />
        </div>
        {account.platform === "facebook" ? <FacebookDailyFields /> : <div>
          <label className="label">{isTT ? "Profile Views Per Day" : "Reach Per Day"}</label>
          <input type="number" min="0" className="input" value={reach} onChange={(e) => setReach(e.target.value)} placeholder="0" />
        </div>}
      </div>

      <div className="flex justify-end gap-3">
        <button type="submit" className="btn-primary" disabled={pending}>
          <Save className="w-4 h-4" />
          {pending ? "Menyimpan…" : "Simpan Data Hari Ini"}
        </button>
      </div>
    </form>
  );
}
