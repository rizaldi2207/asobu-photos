// Compares the keys stored in PostgreSQL with the objects in RustFS.
// Read-only. Runs inside the backend container; use verify.ps1 / verify.sh.
// DEEP=1 also downloads every object, which proves the bytes are readable.
import { pool, query } from "./src/db/pool.js";
import { minioClient, BUCKET, getObjectStream } from "./src/lib/storage.js";

const deep = process.env.DEEP === "1";
const objects = new Map();
for await (const o of minioClient.listObjectsV2(BUCKET, "", true)) objects.set(o.name, o.size);

const { rows } = await query("SELECT id, object_key, thumb_key, size_bytes FROM photos");
const { rows: [c] } = await query(
  `SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM albums) AS albums,
          (SELECT COUNT(*) FROM share_links) AS shares`
);

const problems = [];
const expected = new Map();
for (const r of rows) {
  expected.set(r.object_key, Number(r.size_bytes));
  expected.set(r.thumb_key, null);
}
for (const [key, size] of expected) {
  if (!objects.has(key)) problems.push(`missing: ${key}`);
  else if (size !== null && objects.get(key) !== size)
    problems.push(`wrong size: ${key} (db ${size}, storage ${objects.get(key)})`);
  else if (deep) {
    try {
      let read = 0;
      for await (const chunk of await getObjectStream(key)) read += chunk.length;
      if (read !== objects.get(key)) problems.push(`short read: ${key}`);
    } catch (err) {
      problems.push(`unreadable: ${key} (${err.message})`);
    }
  }
}
const orphans = [...objects.keys()].filter((k) => !expected.has(k)).length;

console.log(`users=${c.users} albums=${c.albums} share_links=${c.shares}`);
console.log(`photos=${rows.length} expected_objects=${expected.size} stored_objects=${objects.size}`);
console.log(`objects without a photo row: ${orphans} (harmless, only uses space)`);
problems.slice(0, 20).forEach((p) => console.log(p));
if (problems.length > 20) console.log(`... and ${problems.length - 20} more`);

let ok = problems.length === 0;
if (rows.length === 0) {
  console.log("The photos table is empty: probably the wrong or an unrestored volume.");
  ok = false;
}
console.log(ok ? `OK${deep ? " (every object read)" : ""}` : `FAILED: ${problems.length} problem(s)`);
await pool.end();
process.exit(ok ? 0 : 1);
