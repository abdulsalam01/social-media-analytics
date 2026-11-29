import { createClient } from "@libsql/client";
import { readFileSync } from "node:fs";
import { tiktokColumns } from "../lib/tiktok-columns";

async function main() {
  const client = createClient({
    url: "libsql://socmed-insight-prod-abdulsalam01.aws-ap-south-1.turso.io",
    authToken: process.env.IBRAHIM_TURSO_TOKEN || readFileSync(0, "utf8").trim(),
  });
  try {
    const tx = await client.transaction("write");
    try {
      for (const table of ["profile_insight", "content_insight"] as const) {
        const before = await tx.execute(`SELECT COUNT(*) AS n FROM ${table}`);
        const schema = await tx.execute(`PRAGMA table_info(${table})`);
        for (const field of tiktokColumns.filter(field => field.table === table)) {
          if (!schema.rows.some(row => row.name === field.column)) {
            await tx.execute(`ALTER TABLE ${table} ADD COLUMN ${field.definition}`);
          }
        }
        const after = await tx.execute(`SELECT COUNT(*) AS n FROM ${table}`);
        if (before.rows[0].n !== after.rows[0].n) throw Error("Jumlah baris berubah");
        console.log(table, after.rows[0].n, "baris");
      }
      await tx.commit();
    } finally {
      tx.close();
    }
    for (const field of tiktokColumns) {
      const info = await client.execute(`PRAGMA table_info(${field.table})`);
      if (!info.rows.some(row => row.name === field.column)) throw Error("Kolom belum tersedia: " + field.column);
    }
    console.log("Lima kolom terverifikasi di socmed-insight-prod.");
  } finally {
    client.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
