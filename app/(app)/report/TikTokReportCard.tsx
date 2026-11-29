import { dbGet } from "@/lib/db";
import { tiktokReportSql, type TikTokReport } from "@/lib/tiktok-report";

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
function value(n: number | null, suffix = "") { return n === null ? "—" : number.format(n) + suffix; }

export default async function TikTokReportCard({ account, from, to }: { account: number; from: string; to: string }) {
  const data = await dbGet<TikTokReport>(tiktokReportSql, [account, from, to, account, from, to]);
  if (!data) return null;
  return <section className="card p-5 space-y-4">
    <header><h2 className="font-semibold">Retensi video TikTok</h2>
      <p className="hint">Video yang diposting pada {from} hingga {to}. Setiap video dibobot menurut jumlah tayangan.</p>
    </header>
    <dl className="grid gap-3 sm:grid-cols-2">
      {[
        ["Waktu tonton rata-rata", value(data.seconds, " detik"), data.watch_posts],
        ["Menonton video secara utuh", value(data.completion, "%"), data.completion_posts],
      ].map(([label, metric, count]) => <div key={label} className="rounded-xl bg-brand-50 p-4">
        <dt className="text-sm text-brand-800">{label}</dt><dd className="mt-1 text-2xl font-bold tabular-nums">{metric}</dd>
        <dd className="text-xs text-slate-600">{count} video dengan metrik dan tayangan tercatat</dd>
      </div>)}
    </dl>
    <h3 className="text-sm font-semibold">Total interaksi dari input harian</h3>
    <dl className="grid grid-cols-3 gap-2">{[["Suka", data.daily_likes], ["Komentar", data.daily_comments], ["Bagikan", data.daily_shares]].map(([label, n]) =>
      <div key={label} className="border-l-2 border-brand-200 pl-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="font-semibold">{value(n as number | null)}</dd></div>)}</dl>
  </section>;
}
