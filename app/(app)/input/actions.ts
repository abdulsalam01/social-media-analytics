"use server";
import { z } from "zod";
import { replayFacebookFollowersSql } from "@/lib/facebook-followers";
import { dbGet, dbRun, dbTx, txRun, txGet } from "@/lib/db";
import { requireRole } from "@/lib/session";
import { auditLog } from "@/lib/auth";
import { getAccountIdForContent, getAccountIdForProfile, hasAccountAccess } from "@/lib/account-access";

const optionalCount = z.number().int().safe().nonnegative().nullable().optional();
function dailyPlatform(row: { daily_impressions?: number | null; daily_interactions?: number | null; daily_likes?: number | null; daily_comments?: number | null; daily_shares?: number | null }) {
  if (row.daily_impressions !== undefined || row.daily_interactions !== undefined) return "facebook" as const;
  if (row.daily_likes !== undefined || row.daily_comments !== undefined || row.daily_shares !== undefined) return "tiktok" as const;
}
function hasRetention(row: { avg_watch_seconds?: number | null; completion_pct?: number | null }) {
  return row.avg_watch_seconds !== undefined || row.completion_pct !== undefined;
}

const ProfileSchema = z.object({
  account_id: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal salah"),
  visit_per_day: z.number().int().min(0),
  reach_per_day: z.number().int().min(0),
  daily_impressions: optionalCount,
  daily_interactions: optionalCount,
  daily_likes: optionalCount,
  daily_comments: optionalCount,
  daily_shares: optionalCount,
  new_followers: z.number().int().default(0), // signed: + adds, - subtracts
});

async function writeFacebookDay(row: z.infer<typeof ProfileSchema>, id?: number) {
  return dbTx(async tx => {
    const existing = id ? await txGet<{date:string}>(tx, "SELECT date FROM profile_insight WHERE id=? AND account_id=?", [id, row.account_id]) : undefined;
    if (id && !existing) return false;
    const values = [row.date, row.visit_per_day, row.daily_impressions ?? null, row.daily_interactions ?? null, row.new_followers, row.new_followers];
    if (id) {
      await txRun(tx, `UPDATE profile_insight SET date=?, visit_per_day=?, daily_impressions=?, daily_interactions=?,
        new_followers=?, followers_growth=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND account_id=?`, [...values,id,row.account_id]);
    } else {
      await txRun(tx, `INSERT INTO profile_insight(date,visit_per_day,daily_impressions,daily_interactions,new_followers,followers_growth,account_id)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id,date) DO UPDATE SET visit_per_day=excluded.visit_per_day,
        daily_impressions=excluded.daily_impressions, daily_interactions=excluded.daily_interactions,
        new_followers=excluded.new_followers, followers_growth=excluded.followers_growth, updated_at=CURRENT_TIMESTAMP`, [...values,row.account_id]);
    }
    const from = existing && existing.date < row.date ? existing.date : row.date;
    await txRun(tx, replayFacebookFollowersSql, [row.account_id, from]);
    return true;
  });
}

/**
 * Save daily profile insight. `followers` (total) is auto-derived from
 * previous day's followers + this day's delta. User only inputs the delta.
 */
export async function saveProfileInsight(input: unknown) {
  const user = await requireRole(["admin", "editor"]);
  const p = ProfileSchema.safeParse(input);
  if (!p.success) return { ok: false as const, error: p.error.issues[0]?.message ?? "Data tidak valid" };
  const { account_id, date, visit_per_day, reach_per_day, new_followers } = p.data;
  if (!(await hasAccountAccess(user, account_id, dailyPlatform(p.data)))) return { ok: false as const, error: "Kamu tidak punya akses ke akun ini" };

  if (dailyPlatform(p.data) === "facebook") {
    await writeFacebookDay(p.data);
    await auditLog(user.id, "upsert", "profile_insight", account_id, { date, delta: new_followers });
    return { ok: true as const };
  }
  const prev = await dbGet<{ followers: number }>(
    `SELECT COALESCE(
       (SELECT followers FROM profile_insight WHERE account_id = ? AND date < ? ORDER BY date DESC LIMIT 1),
       (SELECT initial_followers FROM accounts WHERE id = ?),
       0
     ) AS followers`,
    [account_id, date, account_id]
  );
  const prevFollowers = prev?.followers ?? 0;
  const followers = Math.max(0, prevFollowers + new_followers);
  const growth = new_followers;

  await dbRun(
    `INSERT INTO profile_insight (account_id, date, visit_per_day, reach_per_day, followers, followers_growth, new_followers, daily_likes, daily_comments, daily_shares, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
     ON CONFLICT(account_id, date) DO UPDATE SET
       visit_per_day = excluded.visit_per_day,
       reach_per_day = excluded.reach_per_day,
       followers = excluded.followers,
       followers_growth = excluded.followers_growth,
       new_followers = excluded.new_followers,
       daily_likes = COALESCE(excluded.daily_likes, profile_insight.daily_likes),
       daily_comments = COALESCE(excluded.daily_comments, profile_insight.daily_comments),
       daily_shares = COALESCE(excluded.daily_shares, profile_insight.daily_shares),
       updated_at = datetime('now')`,
    [account_id, date, visit_per_day, reach_per_day, followers, growth, new_followers, p.data.daily_likes ?? null, p.data.daily_comments ?? null, p.data.daily_shares ?? null]
  );

  await auditLog(user.id, "upsert", "profile_insight", account_id, { date, delta: new_followers });
  return { ok: true as const };
}

const ContentRowSchema = z.object({
  account_id: z.number().int().positive(),
  post_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().max(200).nullable().optional().transform((v) => (v && v.length ? v : null)),
  link: z.string().nullable(),
  profile_visit: z.number().int().min(0),
  likes: z.number().int().min(0),
  comments: z.number().int().min(0),
  shares: z.number().int().min(0),
  saves: z.number().int().min(0),
  reposts: z.number().int().min(0).default(0),
  follows: z.number().int().min(0),
  reach: z.number().int().min(0),
  impression: z.number().int().min(0),
  detail_clicks: optionalCount,
  avg_watch_seconds: z.number().finite().nonnegative().nullable().optional(),
  completion_pct: z.number().finite().min(0).max(100).nullable().optional(),
  plays: z.number().int().min(0),
});

export async function saveContentRows(input: unknown) {
  const user = await requireRole(["admin", "editor"]);
  const parsed = z.array(ContentRowSchema).min(1).max(200).safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Data konten tidak valid" };
  const accountIds = [...new Set(parsed.data.map((row) => row.account_id))];
  const tiktokAccounts = new Set(parsed.data.filter(hasRetention).map(row => row.account_id));
  const facebookAccounts = new Set(parsed.data.filter(r => r.detail_clicks !== undefined).map(r => r.account_id));
  for (const accountId of accountIds) {
    if (!(await hasAccountAccess(user, accountId, tiktokAccounts.has(accountId) ? "tiktok" : facebookAccounts.has(accountId) ? "facebook" : undefined))) return { ok: false as const, error: "Kamu tidak punya akses ke salah satu akun" };
  }

  await dbTx(async (tx) => {
    for (const r of parsed.data) {
      const engagement = r.likes + r.comments + r.shares + r.saves + r.reposts;
      const denom = r.reach > 0 ? r.reach : r.plays;
      const rate = denom > 0 ? engagement / denom : 0;
      await txRun(tx,
        `INSERT INTO content_insight
         (account_id, post_date, title, link, profile_visit, likes, comments, shares, saves, reposts, follows, reach, impression, plays, engagement, engagement_rate, detail_clicks, avg_watch_seconds, completion_pct, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
        [r.account_id, r.post_date, r.title ?? null, r.link, r.profile_visit, r.likes, r.comments,
         r.shares, r.saves, r.reposts, r.follows, r.reach, r.impression, r.plays, engagement, rate, r.detail_clicks ?? null, r.avg_watch_seconds ?? null, r.completion_pct ?? null]
      );
    }
  });

  await auditLog(user.id, "bulk_insert", "content_insight", parsed.data[0].account_id, { count: parsed.data.length });
  return { ok: true as const, count: parsed.data.length };
}

const ProfileUpdateSchema = ProfileSchema.extend({ id: z.number().int().positive() });

export async function updateProfileInsight(input: unknown) {
  const user = await requireRole(["admin", "editor"]);
  const p = ProfileUpdateSchema.safeParse(input);
  if (!p.success) return { ok: false as const, error: p.error.issues[0]?.message ?? "Data tidak valid" };
  const { id, account_id, date, visit_per_day, reach_per_day, new_followers } = p.data;
  if (!(await hasAccountAccess(user, account_id, dailyPlatform(p.data)))) return { ok: false as const, error: "Kamu tidak punya akses ke akun ini" };

  if (dailyPlatform(p.data) === "facebook") {
    if (!(await writeFacebookDay(p.data, id))) return { ok: false as const, error: "Data tidak ditemukan" };
    await auditLog(user.id, "update", "profile_insight", id, { date });
    return { ok: true as const };
  }
  const prev = await dbGet<{ followers: number }>(
    `SELECT COALESCE(
       (SELECT followers FROM profile_insight WHERE account_id = ? AND date < ? AND id != ? ORDER BY date DESC LIMIT 1),
       (SELECT initial_followers FROM accounts WHERE id = ?),
       0
     ) AS followers`,
    [account_id, date, id, account_id]
  );
  const prevFollowers = prev?.followers ?? 0;
  const followers = Math.max(0, prevFollowers + new_followers);
  const growth = new_followers;

  const res = await dbRun(
    `UPDATE profile_insight
     SET date = ?, visit_per_day = ?, reach_per_day = ?, followers = ?, followers_growth = ?, new_followers = ?, daily_likes = CASE WHEN ? THEN ? ELSE daily_likes END, daily_comments = CASE WHEN ? THEN ? ELSE daily_comments END, daily_shares = CASE WHEN ? THEN ? ELSE daily_shares END, updated_at = datetime('now')
     WHERE id = ? AND account_id = ?`,
    [date, visit_per_day, reach_per_day, followers, growth, new_followers,
     Number(p.data.daily_likes !== undefined), p.data.daily_likes ?? null,
     Number(p.data.daily_comments !== undefined), p.data.daily_comments ?? null,
     Number(p.data.daily_shares !== undefined), p.data.daily_shares ?? null, id, account_id]
  );
  if (res.changes === 0) return { ok: false as const, error: "Data tidak ditemukan" };
  await auditLog(user.id, "update", "profile_insight", id, { date });
  return { ok: true as const };
}

export async function deleteProfileInsight(id: number) {
  const user = await requireRole(["admin", "editor"]);
  const accountId = await getAccountIdForProfile(id);
  if (!accountId || !(await hasAccountAccess(user, accountId))) return { ok: false as const, error: "Data tidak ditemukan atau akses ditolak" };
  const res = await dbTx(async tx => {
    const facebook = await txGet<{ date: string }>(tx, "SELECT p.date FROM profile_insight p JOIN accounts a ON a.id=p.account_id WHERE p.id=? AND a.platform='facebook'", [id]);
    const result = await txRun(tx, "DELETE FROM profile_insight WHERE id=? AND account_id=?", [id,accountId]);
    if (facebook) await txRun(tx, replayFacebookFollowersSql, [accountId,facebook.date]);
    return result;
  });
  if (res.changes === 0) return { ok: false as const, error: "Data tidak ditemukan" };
  await auditLog(user.id, "delete", "profile_insight", id);
  return { ok: true as const };
}

const ContentUpdateSchema = ContentRowSchema.extend({ id: z.number().int().positive() });

export async function updateContentInsight(input: unknown) {
  const user = await requireRole(["admin", "editor"]);
  const p = ContentUpdateSchema.safeParse(input);
  if (!p.success) return { ok: false as const, error: "Data konten tidak valid" };
  const r = p.data;
  if (!(await hasAccountAccess(user, r.account_id, hasRetention(r) ? "tiktok" : r.detail_clicks !== undefined ? "facebook" : undefined))) return { ok: false as const, error: "Kamu tidak punya akses ke akun ini" };
  const engagement = r.likes + r.comments + r.shares + r.saves + r.reposts;
  const denom = r.reach > 0 ? r.reach : r.plays;
  const rate = denom > 0 ? engagement / denom : 0;
  const res = await dbRun(
    `UPDATE content_insight SET
       post_date = ?, title = ?, link = ?, profile_visit = ?, likes = ?, comments = ?,
       shares = ?, saves = ?, reposts = ?, follows = ?, reach = ?, impression = ?, plays = ?,
       engagement = ?, engagement_rate = ?, detail_clicks = COALESCE(?, detail_clicks), avg_watch_seconds = CASE WHEN ? THEN ? ELSE avg_watch_seconds END, completion_pct = CASE WHEN ? THEN ? ELSE completion_pct END, updated_at = datetime('now')
     WHERE id = ? AND account_id = ?`,
    [r.post_date, r.title ?? null, r.link, r.profile_visit, r.likes, r.comments,
     r.shares, r.saves, r.reposts, r.follows, r.reach, r.impression, r.plays,
     engagement, rate, r.detail_clicks ?? null, Number(r.avg_watch_seconds !== undefined), r.avg_watch_seconds ?? null, Number(r.completion_pct !== undefined), r.completion_pct ?? null, r.id, r.account_id]
  );
  if (res.changes === 0) return { ok: false as const, error: "Data tidak ditemukan" };
  await auditLog(user.id, "update", "content_insight", r.id, { post_date: r.post_date });
  return { ok: true as const };
}

export async function deleteContentInsight(id: number) {
  const user = await requireRole(["admin", "editor"]);
  const accountId = await getAccountIdForContent(id);
  if (!accountId || !(await hasAccountAccess(user, accountId))) return { ok: false as const, error: "Data tidak ditemukan atau akses ditolak" };
  const res = await dbRun("DELETE FROM content_insight WHERE id = ?", [id]);
  if (res.changes === 0) return { ok: false as const, error: "Data tidak ditemukan" };
  await auditLog(user.id, "delete", "content_insight", id);
  return { ok: true as const };
}
