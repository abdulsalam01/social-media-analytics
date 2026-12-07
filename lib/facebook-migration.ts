import type { Client, InStatement } from "@libsql/client";

const metrics = [
  ["profile_insight", "daily_impressions"], ["profile_insight", "daily_interactions"],
  ["content_insight", "detail_clicks"],
] as const;

// SQLite stores the platform CHECK inside the table definition. Preserve its
// other constraints, indexes, triggers, row IDs and AUTOINCREMENT high-water mark.
export async function migrateFacebook(client: Client) {
  const statements: InStatement[] = [];
  const schema = await client.execute("SELECT sql FROM sqlite_schema WHERE type='table' AND name='accounts'");
  const original = String(schema.rows[0].sql);
  const oldCheck = /platform\s+IN\s*\(\s*'instagram'\s*,\s*'tiktok'\s*\)/i;
  if (oldCheck.test(original)) {
    const replacement = original.replace(/^CREATE TABLE\s+["`\[]?accounts["`\]]?/i, "CREATE TABLE accounts_fb_copy")
      .replace(oldCheck, "platform IN ('instagram','tiktok','facebook')");
    const objects = await client.execute("SELECT sql FROM sqlite_schema WHERE tbl_name='accounts' AND type IN ('index','trigger') AND sql IS NOT NULL ORDER BY rowid");
    // Check every dependent table inside the transaction, before commit.
    const dependents = await client.execute(`SELECT DISTINCT m.name FROM sqlite_schema m,
      pragma_foreign_key_list(m.name) fk WHERE m.type='table' AND fk."table"='accounts'`);
    const counts = dependents.rows.map(({ name }) => {
      const table = '"' + String(name).replaceAll('"', '""') + '"';
      return `(SELECT COUNT(*) FROM ${table})`;
    }).join(", ");
    statements.push(
      "CREATE TEMP TABLE fb_guard(ok INTEGER NOT NULL CHECK(ok=1))",
      "INSERT INTO fb_guard SELECT foreign_keys=0 FROM pragma_foreign_keys",
      "CREATE TEMP TABLE fb_sequence AS SELECT seq FROM sqlite_sequence WHERE name='accounts'",
      ...(counts ? [`CREATE TEMP TABLE fb_counts AS SELECT ${counts}`] : []),
      replacement,
      "INSERT INTO accounts_fb_copy SELECT * FROM accounts",
      "INSERT INTO fb_guard SELECT NOT EXISTS(SELECT * FROM accounts EXCEPT SELECT * FROM accounts_fb_copy)",
      "DROP TABLE accounts",
      "ALTER TABLE accounts_fb_copy RENAME TO accounts",
      "UPDATE sqlite_sequence SET seq=MAX(seq, COALESCE((SELECT seq FROM fb_sequence),0)) WHERE name='accounts'",
      ...objects.rows.map(row => String(row.sql)),
      "INSERT INTO fb_guard SELECT NOT EXISTS(SELECT 1 FROM pragma_foreign_key_check)",
      ...(counts ? [`INSERT INTO fb_guard SELECT NOT EXISTS(SELECT ${counts} EXCEPT SELECT * FROM fb_counts)`, "DROP TABLE temp.fb_counts"] : []),
      "DROP TABLE temp.fb_sequence", "DROP TABLE temp.fb_guard",
    );
  }
  for (const [table, column] of metrics) {
    const info = await client.execute(`PRAGMA table_info(${table})`);
    if (!info.rows.some(row => row.name === column))
      statements.push(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER CHECK(${column} >= 0)`);
  }
  // migrate() suspends FK cascades on its own connection and rolls the entire
  // batch back on any error, including a failed data/integrity comparison.
  if (statements.length) await client.migrate(statements);
}
