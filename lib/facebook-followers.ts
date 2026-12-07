// Replay signed daily changes starting at the earliest affected date. The
// recursive step clamps losses at zero before applying the next day's change.
export const replayFacebookFollowersSql = `
  WITH RECURSIVE days AS (
    SELECT id, new_followers, ROW_NUMBER() OVER (ORDER BY date) AS n
    FROM profile_insight WHERE account_id = ?1 AND date >= ?2
  ), totals(n, followers) AS (
    SELECT 0, COALESCE((SELECT followers FROM profile_insight WHERE account_id=?1 AND date < ?2 ORDER BY date DESC LIMIT 1),
                       (SELECT initial_followers FROM accounts WHERE id=?1))
    UNION ALL
    SELECT d.n, MAX(0, t.followers + d.new_followers)
    FROM totals t JOIN days d ON d.n=t.n+1
  ), balances AS (
    SELECT d.id, t.followers FROM days d JOIN totals t ON t.n=d.n
  )
  UPDATE profile_insight SET followers=b.followers FROM balances b
  WHERE profile_insight.id=b.id AND profile_insight.followers<>b.followers`;
