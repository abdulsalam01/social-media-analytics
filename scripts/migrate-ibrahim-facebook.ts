import { createClient } from "@libsql/client";
import { readFileSync } from "node:fs";
import { migrateFacebook } from "../lib/facebook-migration";

async function main() {
  const client = createClient({
    url: "libsql://socmed-insight-prod-abdulsalam01.aws-ap-south-1.turso.io",
    authToken: process.env.IBRAHIM_TURSO_TOKEN || readFileSync(0, "utf8").trim(),
  });
  try {
    const counts = "SELECT (SELECT COUNT(*) FROM accounts) AS accounts, (SELECT COUNT(*) FROM profile_insight) AS profiles, (SELECT COUNT(*) FROM content_insight) AS posts, (SELECT COUNT(*) FROM user_account_access) AS assignments";
    console.log("Sebelum", (await client.execute(counts)).rows[0]);
    await migrateFacebook(client);
    const schema = await client.execute("SELECT sql FROM sqlite_schema WHERE name='accounts' AND type='table'");
    if (!String(schema.rows[0].sql).includes("'facebook'")) throw Error("Platform Facebook belum terverifikasi");
    for (const [table, columns] of [["profile_insight", ["daily_impressions", "daily_interactions"]], ["content_insight", ["detail_clicks"]]] as const) {
      const info = await client.execute(`PRAGMA table_info(${table})`);
      if (columns.some(name => !info.rows.some(row => row.name === name))) throw Error("Kolom belum terverifikasi");
    }
    console.log("Terverifikasi", (await client.execute(counts)).rows[0]);
  } finally { client.close(); }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
