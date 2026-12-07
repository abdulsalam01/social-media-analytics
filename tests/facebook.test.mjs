import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import { replayFacebookFollowersSql } from "../lib/facebook-followers.ts";
import { migrateFacebook } from "../lib/facebook-migration.ts";

test("signed follower changes use baseline, clamp at zero and replay later days after correction", async () => {
  const db = createClient({ url:"file::memory:" });
  try {
    await db.executeMultiple(`
      CREATE TABLE accounts(id INTEGER PRIMARY KEY, initial_followers INTEGER);
      CREATE TABLE profile_insight(id INTEGER PRIMARY KEY, account_id INTEGER, date TEXT, followers INTEGER, new_followers INTEGER);
      INSERT INTO accounts VALUES(1,100);
      INSERT INTO profile_insight VALUES(1,1,'2026-12-01',0,5),(2,1,'2026-12-02',0,-110),(3,1,'2026-12-03',0,12);
    `);
    const replay = (from) => db.execute({sql:replayFacebookFollowersSql,args:[1,from]});
    const totals = async () => (await db.execute("SELECT followers FROM profile_insight ORDER BY date")).rows.map(r=>r.followers);
    await replay("2026-12-01");
    assert.deepEqual(await totals(),[105,0,12]);
    await db.execute("UPDATE profile_insight SET new_followers=-10 WHERE id=2");
    await replay("2026-12-02");
    assert.deepEqual(await totals(),[105,95,107]);
  } finally { db.close(); }
});

test("Facebook migration preserves accounts, dependent rows, indexes, uniqueness and sequence across retries", async () => {
  const db = createClient({url:"file::memory:"});
  try {
    await db.executeMultiple(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE accounts(id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT CHECK(platform IN ('instagram','tiktok')), handle TEXT, UNIQUE(platform, handle));
      CREATE INDEX accounts_handle ON accounts(handle);
      CREATE TABLE profile_insight(id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE);
      CREATE TABLE content_insight(id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE);
      INSERT INTO accounts VALUES(4,'instagram','example'),(10,'tiktok','later');
      DELETE FROM accounts WHERE id=10;
      INSERT INTO profile_insight VALUES(8,4);
      INSERT INTO content_insight VALUES(12,4);
    `);
    await migrateFacebook(db);
    await migrateFacebook(db);
    for (const [table,id] of [["profile_insight",8],["content_insight",12]]) {
      assert.deepEqual((await db.execute("SELECT id,account_id FROM "+table)).rows.map(r=>[r.id,r.account_id]),[[id,4]]);
    }
    assert.equal((await db.execute("SELECT handle FROM accounts WHERE id=4")).rows[0].handle,"example");
    assert.equal((await db.execute("INSERT INTO accounts(platform,handle) VALUES('facebook','example')")).lastInsertRowid,11n);
    await assert.rejects(db.execute("INSERT INTO accounts(platform,handle) VALUES('facebook','example')"));
    assert.equal((await db.execute("SELECT name FROM sqlite_schema WHERE name='accounts_handle'")).rows.length,1);
    assert.equal((await db.execute("PRAGMA foreign_key_check")).rows.length,0);
  } finally {db.close();}
});
