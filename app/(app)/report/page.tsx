import { dbAll } from "@/lib/db";
import { computeRangeSummary, contentEngagementRateSql, contentEngagementSql, growthDelta } from "@/lib/calc";
import { currentMonth, isValidISODate, monthRange, todayInTimeZone, weekLabel, weekStartOf } from "@/lib/dates";
import Link from "next/link";
import { fmtNum, fmtPct, fmtDate } from "@/lib/utils";
import PlatformBadge from "@/components/PlatformBadge";
import EmptyState from "@/components/EmptyState";
import AccountPicker from "@/components/AccountPicker";
import TikTokReportCard from "./TikTokReportCard";
import PrintButton from "./PrintButton";
import PeriodPicker from "./PeriodPicker";
import ReportSubNav from "./ReportSubNav";
import { TrendingUp, TrendingDown, Minus, ExternalLink } from "lucide-react";
import { getAccessibleAccounts, resolveActiveAccount } from "@/lib/account-access";
import { requirePageRole } from "@/lib/session";
import FollowerImpactCard from "@/components/FollowerImpactCard";

export const dynamic = "force-dynamic";

type Mode = "day" | "week" | "month" | "year" | "range";

function resolvePeriod(mode: Mode, week: string, month: string, from: string, to: string): { from: string; to: string; label: string; prevFrom: string; prevTo: string } {
  const shift = (iso: string, days: number) => {
    const d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  if (mode === "year") {
    const year = month.slice(0, 4);
    const prev = String(Number(year) - 1);
    return { from: `${year}-01-01`, to: `${year}-12-31`, prevFrom: `${prev}-01-01`, prevTo: `${prev}-12-31`, label: `Tahun ${year}` };
  }
  if (mode === "day") {
    const day = isValidISODate(from) ? from : todayInTimeZone();
    return { from: day, to: day, label: `Harian: ${day}`, prevFrom: shift(day, -1), prevTo: shift(day, -1) };
  }
  if (mode === "month") {
    const key = month && /^\d{4}-\d{2}$/.test(month) ? month : currentMonth();
    const m = monthRange(key);
    const [y, mm] = key.split("-").map((x) => parseInt(x));
    const prevM = new Date(Date.UTC(y, mm - 2, 1));
    const prevKey = `${prevM.getUTCFullYear()}-${String(prevM.getUTCMonth() + 1).padStart(2, "0")}`;
    const prev = monthRange(prevKey);
    return { from: m.from, to: m.to, label: m.label, prevFrom: prev.from, prevTo: prev.to };
  }
  if (mode === "range") {
    // Fallback to last 30 days if from/to missing or malformed
    if (!isValidISODate(from) || !isValidISODate(to) || from > to) {
      const todayISO = todayInTimeZone();
      const from30 = shift(todayISO, -29);
      return {
        from: from30, to: todayISO,
        label: `${from30} → ${todayISO} (default 30 hari)`,
        prevFrom: shift(from30, -30), prevTo: shift(from30, -1),
      };
    }
    const days = Math.max(1, Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000) + 1);
    return {
      from, to, label: `${from} → ${to}`,
      prevFrom: shift(from, -days), prevTo: shift(from, -1),
    };
  }
  // week
  const w = isValidISODate(week) ? week : (() => {
    const d = todayInTimeZone();
    return weekStartOf(d);
  })();
  const end = shift(w, 6);
  return { from: w, to: end, label: `Minggu: ${weekLabel(w)}`, prevFrom: shift(w, -7), prevTo: shift(w, -1) };
}

export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<{ account?: string; mode?: string; week?: string; month?: string; view?: string; page?: string; from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const user = await requirePageRole(["admin", "editor", "viewer"]);
  const accounts = await getAccessibleAccounts(user);
  if (accounts.length === 0) {
    return (
      <EmptyState
        title={user.role === "admin" ? "Belum ada akun" : "Belum ada akun yang ditugaskan"}
        description={user.role === "admin" ? "Tambah akun sosmed dulu." : "Minta admin menugaskan akun agar laporan dapat dilihat."}
        ctaHref={user.role === "admin" ? "/accounts/new" : undefined}
        ctaLabel={user.role === "admin" ? "Tambah Akun" : undefined}
      />
    );
  }

  const account = await resolveActiveAccount(accounts, sp.account);
  const mode = ((account.platform === "tiktok" ? ["day", "week", "month", "year", "range"] : ["day", "week", "month", "range"]).includes(sp.mode || "") ? sp.mode : "week") as Mode;
  const week = sp.week || weekStartOf(todayInTimeZone());
  const month = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(sp.month || "") ? sp.month! : currentMonth();
  const period = resolvePeriod(mode, week, month, sp.from || "", sp.to || "");

  const isTT = account.platform === "tiktok";
  const isFB = account.platform === "facebook";
  const retentionOnly = isTT && sp.view === "retention";
  const viewParams = new URLSearchParams({ account: String(account.id), mode, week, month, from: period.from, to: period.to });
  const picker = <PeriodPicker mode={mode} week={week} month={month} from={sp.from || ""} to={sp.to || ""} account={account.id} tiktok={isTT} />;
  const retention = isTT && <TikTokReportCard account={account.id} from={period.from} to={period.to} />;
  if (retentionOnly) return <div className="space-y-5">
    <Link href={`/report?${viewParams}`} className="btn-secondary no-print">← Ringkasan laporan</Link>
    <header><h1 className="text-2xl font-bold">Waktu tonton TikTok</h1><p>{account.name} · {period.label}</p></header>
    {picker}{retention}
  </div>;

  const [cur, prev] = await Promise.all([
    computeRangeSummary(account.id, period.from, period.to, account.initial_followers),
    computeRangeSummary(account.id, period.prevFrom, period.prevTo, account.initial_followers),
  ]);
  const pageSize = 50;
  const pages = Math.max(1, Math.ceil(cur.total_content / pageSize));
  const page = Math.min(pages, Math.max(1, parseInt(sp.page || "1", 10) || 1));
  const paginated = (isTT || isFB) && sp.view !== "print";
  const delta = growthDelta(cur, prev);
  const engagementSql = contentEngagementSql();
  const engagementRateSql = contentEngagementRateSql();

  const posts = await dbAll<{
    id: number; post_date: string; title: string | null; link: string | null; likes: number; comments: number; shares: number; saves: number;
    detail_clicks: number; reach: number; plays: number; impression: number; engagement: number; engagement_rate: number;
  }>(
    `SELECT id, detail_clicks, post_date, title, link, likes, comments, shares, saves, reach, plays, impression,
            ${engagementSql} AS engagement,
            ${engagementRateSql} AS engagement_rate
     FROM content_insight
     WHERE account_id = ? AND post_date >= ? AND post_date <= ?
     ORDER BY post_date ASC, id ASC ${paginated ? "LIMIT ? OFFSET ?" : ""}`,
    [account.id, period.from, period.to, ...(paginated ? [pageSize, (page - 1) * pageSize] : [])]
  );

  const growthLabelPrev = mode === "day" ? "vs Hari Sebelumnya" : mode === "week" ? "vs Minggu Lalu" : mode === "year" ? "vs Tahun Lalu" : mode === "month" ? "vs Bulan Lalu" : "vs Rentang Sebelumnya";

  const rows: Array<{ label: string; cur: number; delta: number | undefined; isPct?: boolean }> = [
    { label: "Total Followers", cur: cur.total_followers, delta: delta.total_followers },
    ...(account.initial_followers > 0 ? [
      { label: "Initial Followers", cur: cur.initial_followers, delta: undefined },
      { label: "Dampak sejak Initial", cur: cur.followers_impact, delta: delta.followers_impact },
      { label: "Pertumbuhan dari Initial", cur: cur.followers_impact_rate, delta: delta.followers_impact_rate, isPct: true },
    ] : []),
    { label: "Penambahan Follower", cur: cur.total_new_followers, delta: delta.total_new_followers },
    { label: "Total Content", cur: cur.total_content, delta: delta.total_content },
    ...(isTT
      ? [
          { label: "Total Video Views Account", cur: cur.total_visit_account, delta: delta.total_visit_account },
          { label: "Total Profile Views Account", cur: cur.total_reach_account, delta: delta.total_reach_account },
          { label: "Total Video Plays", cur: cur.total_plays, delta: delta.total_plays },
        ]
      : isFB ? [
          { label: "Kunjungan harian", cur: cur.total_visit_account, delta: delta.total_visit_account },
          { label: "Tayangan harian", cur: cur.daily_impressions, delta: delta.daily_impressions },
          { label: "Interaksi harian", cur: cur.daily_interactions, delta: delta.daily_interactions },
          { label: "Tayangan konten", cur: cur.total_impression, delta: delta.total_impression },
          { label: "Reach / Pemirsa konten", cur: cur.total_reach_content, delta: delta.total_reach_content },
          { label: "Klik detail", cur: cur.detail_clicks, delta: delta.detail_clicks },
        ] : [
          { label: "Total Visit Account", cur: cur.total_visit_account, delta: delta.total_visit_account },
          { label: "Total Reach Account", cur: cur.total_reach_account, delta: delta.total_reach_account },
          { label: "Total Reach Content", cur: cur.total_reach_content, delta: delta.total_reach_content },
        ]),
    { label: isFB ? "Tanggapan konten" : "Total Likes", cur: cur.total_likes, delta: delta.total_likes },
    { label: "Total Comment", cur: cur.total_comments, delta: delta.total_comments },
    { label: "Total Share", cur: cur.total_shares, delta: delta.total_shares },
    ...(!isFB ? [{ label: "Total Save", cur: cur.total_saves, delta: delta.total_saves }] : []),
    { label: "Total Engagement", cur: cur.total_engagement, delta: delta.total_engagement },
    { label: "Engagement by Reach", cur: cur.engagement_by_reach, delta: delta.engagement_by_reach, isPct: true },
    { label: "Engagement by Followers", cur: cur.engagement_by_followers, delta: delta.engagement_by_followers, isPct: true },
    ...(isTT ? [{ label: "Engagement by Play", cur: cur.engagement_by_play, delta: delta.engagement_by_play, isPct: true }] : []),
  ];

  return (
    <div className="space-y-6">
      <div className="no-print flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laporan</h1>
          <p className="text-sm text-slate-500">Ringkasan performa harian / mingguan / bulanan / rentang.</p>
          <div className="mt-3"><ReportSubNav /></div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <AccountPicker accounts={accounts} current={account.id} basePath="/report" />
          {picker}
          {isTT && <Link href={`/report?${viewParams}&view=retention`} className="btn-secondary">Filter waktu tonton</Link>}
          <PrintButton />
        </div>
      </div>

      {retention}
      <FollowerImpactCard
        accountId={account.id}
        initialFollowers={account.initial_followers}
        currentFollowers={cur.total_followers}
        periodLabel={period.label}
        canEdit={user.role !== "viewer"}
      />

      <div className="card overflow-hidden">
        <div className="p-6 bg-gradient-to-r from-brand-600 to-brand-400 text-white">
          <div className="flex items-start justify-between flex-wrap gap-4">
            <div>
              <div className="text-xs uppercase tracking-wider opacity-80">Laporan Analytics</div>
              <h2 className="text-2xl font-bold mt-1">{account.name}</h2>
              <div className="text-sm opacity-90 mt-1">@{account.handle} • {period.label}</div>
              <div className="text-xs opacity-75 mt-0.5">{period.from} — {period.to}</div>
            </div>
            <PlatformBadge platform={account.platform} size="md" />
          </div>
          <div className="text-xs mt-4 opacity-80">Digenerate: {fmtDate(new Date().toISOString())}</div>
        </div>

        <div className="p-6">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Ringkasan Periode</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-4">Metric</th>
                  <th className="py-2 pr-4 text-right">Achievement</th>
                  <th className="py-2 pr-4 text-right">{growthLabelPrev}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label} className="border-b border-slate-100">
                    <td className="py-2.5 pr-4 text-slate-700">{r.label}</td>
                    <td className="py-2.5 pr-4 text-right font-semibold text-slate-900">
                      {r.isPct ? fmtPct(r.cur) : fmtNum(r.cur)}
                    </td>
                    <td className="py-2.5 pr-4 text-right">
                      <GrowthPill value={r.delta} isPct={r.isPct} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {posts.length > 0 && (
          <div className="px-6 pb-6">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Detail Konten ({cur.total_content})</h3>
            {paginated && pages > 1 && <nav aria-label="Halaman detail konten" className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <span>Halaman {page} dari {pages}</span>
              {page > 1 && <Link className="btn-secondary no-print" href={`/report?${viewParams}&page=${page - 1}`}>Sebelumnya</Link>}
              {page < pages && <Link className="btn-secondary no-print" href={`/report?${viewParams}&page=${page + 1}`}>Berikutnya</Link>}
              <Link className="btn-ghost no-print" href={`/report?${viewParams}&view=print`}>Tampilkan semua untuk cetak</Link>
            </nav>}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-200 uppercase">
                    <th className="py-2 pr-3">Tanggal</th>
                    <th className="py-2 pr-3">Judul</th>
                    <th className="py-2 pr-3">Link</th>
                    <th className="py-2 pr-3 text-right">{isFB ? "Tanggapan" : "Like"}</th>
                    <th className="py-2 pr-3 text-right">Comment</th>
                    <th className="py-2 pr-3 text-right">Share</th>
                    <th className="py-2 pr-3 text-right">{isFB ? "Klik detail" : "Save"}</th>
                    {isFB && <th className="py-2 pr-3 text-right">Tayangan</th>}
                    <th className="py-2 pr-3 text-right">{isTT ? "Plays" : "Reach"}</th>
                    <th className="py-2 pr-3 text-right">Engagement</th>
                    <th className="py-2 pr-3 text-right">ER</th>
                  </tr>
                </thead>
                <tbody>
                  {posts.map((p) => (
                    <tr key={p.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                      <td className="py-2 pr-3 text-slate-600 whitespace-nowrap">{fmtDate(p.post_date)}</td>
                      <td className="py-2 pr-3 max-w-[240px]">
                        <Link
                          href={`/content/${p.id}?from=${encodeURIComponent(`/report?account=${account.id}&mode=${mode}${sp.week ? `&week=${sp.week}` : ""}${sp.month ? `&month=${sp.month}` : ""}${sp.from ? `&from=${sp.from}` : ""}${sp.to ? `&to=${sp.to}` : ""}`)}`}
                          className="hover:underline"
                        >
                          {p.title ? (
                            <span className="font-medium text-brand-700 truncate block" title={p.title}>{p.title}</span>
                          ) : (
                            <span className="text-slate-400 italic">Lihat detail</span>
                          )}
                        </Link>
                      </td>
                      <td className="py-2 pr-3 max-w-[120px] truncate">
                        {p.link ? (
                          <a href={p.link} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline inline-flex items-center gap-1">
                            Buka <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right">{fmtNum(p.likes)}</td>
                      <td className="py-2 pr-3 text-right">{fmtNum(p.comments)}</td>
                      <td className="py-2 pr-3 text-right">{fmtNum(p.shares)}</td>
                      <td className="py-2 pr-3 text-right">{fmtNum(isFB ? p.detail_clicks ?? 0 : p.saves)}</td>
                      {isFB && <td className="py-2 pr-3 text-right">{fmtNum(p.impression)}</td>}
                      <td className="py-2 pr-3 text-right">{fmtNum(isTT ? p.plays : p.reach)}</td>
                      <td className="py-2 pr-3 text-right font-semibold">{fmtNum(p.engagement)}</td>
                      <td className="py-2 pr-3 text-right">{fmtPct(p.engagement_rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function GrowthPill({ value, isPct }: { value: number | undefined; isPct?: boolean }) {
  if (value === undefined || value === 0) {
    return (
      <span className="badge-slate">
        <Minus className="w-3 h-3" /> —
      </span>
    );
  }
  const positive = value > 0;
  const label = isPct ? fmtPct(Math.abs(value)) : fmtNum(Math.abs(value));
  return positive ? (
    <span className="badge-green">
      <TrendingUp className="w-3 h-3" /> +{label}
    </span>
  ) : (
    <span className="badge-red">
      <TrendingDown className="w-3 h-3" /> −{label}
    </span>
  );
}
