// Nullable by design: historical rows have no reported TikTok observations.
export const tiktokColumns = [
  { table: "profile_insight", column: "daily_likes", definition: "daily_likes INTEGER CHECK(daily_likes >= 0)" },
  { table: "profile_insight", column: "daily_comments", definition: "daily_comments INTEGER CHECK(daily_comments >= 0)" },
  { table: "profile_insight", column: "daily_shares", definition: "daily_shares INTEGER CHECK(daily_shares >= 0)" },
  { table: "content_insight", column: "avg_watch_seconds", definition: "avg_watch_seconds REAL CHECK(avg_watch_seconds >= 0)" },
  { table: "content_insight", column: "completion_pct", definition: "completion_pct REAL CHECK(completion_pct BETWEEN 0 AND 100)" },
] as const;
