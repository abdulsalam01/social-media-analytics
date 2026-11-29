// Each metric uses only plays from posts where that metric was recorded.
export function weightedPlaybackSql(column: "avg_watch_seconds" | "completion_pct") {
  return `SUM(${column} * plays) / NULLIF(SUM(CASE WHEN ${column} IS NOT NULL THEN plays END), 0)`;
}

export const tiktokReportSql = `
  SELECT * FROM (
    SELECT SUM(daily_likes) AS daily_likes, SUM(daily_comments) AS daily_comments,
           SUM(daily_shares) AS daily_shares
    FROM profile_insight WHERE account_id = ? AND date BETWEEN ? AND ?
  ) CROSS JOIN (
    SELECT ${weightedPlaybackSql("avg_watch_seconds")} AS seconds,
           ${weightedPlaybackSql("completion_pct")} AS completion,
           COUNT(CASE WHEN avg_watch_seconds IS NOT NULL AND plays > 0 THEN 1 END) AS watch_posts,
           COUNT(CASE WHEN completion_pct IS NOT NULL AND plays > 0 THEN 1 END) AS completion_posts
    FROM content_insight WHERE account_id = ? AND post_date BETWEEN ? AND ?
  )`;
export type TikTokReport = {
  seconds: number | null;
  completion: number | null;
  daily_likes: number | null;
  daily_comments: number | null;
  daily_shares: number | null;
  watch_posts: number;
  completion_posts: number;
};
