import { readFile } from "node:fs/promises";
import { neon } from "@neondatabase/serverless";

const expectedTables = new Set([
  "users",
  "profiles",
  "sessions",
  "cart_revisions",
  "cart_items",
  "order_previews",
  "orders",
  "restaurant_suborders",
  "order_items",
  "auth_rate_limits",
  "chat_turns",
  "schema_migrations",
]);

function splitSqlStatements(source) {
  const statements = [];
  let statement = "";
  let quote = null;
  let dollarTag = null;
  let lineComment = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    const next = source[index + 1];

    if (lineComment) {
      statement += character;
      if (character === "\n") lineComment = false;
      continue;
    }

    if (dollarTag) {
      if (source.startsWith(dollarTag, index)) {
        statement += dollarTag;
        index += dollarTag.length - 1;
        dollarTag = null;
      } else {
        statement += character;
      }
      continue;
    }

    if (quote) {
      statement += character;
      if (character === quote) {
        if (next === quote) {
          statement += next;
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (character === "-" && next === "-") {
      statement += character + next;
      index += 1;
      lineComment = true;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      statement += character;
      continue;
    }
    if (character === "$") {
      const match = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(source.slice(index));
      if (match) {
        dollarTag = match[0];
        statement += dollarTag;
        index += dollarTag.length - 1;
        continue;
      }
    }
    if (character === ";") {
      if (statement.trim()) statements.push(statement.trim());
      statement = "";
      continue;
    }
    statement += character;
  }

  if (statement.trim()) statements.push(statement.trim());
  if (quote || dollarTag) throw new Error("Schema file contains an unterminated quoted value");
  return statements.filter(statement => !/^(BEGIN|COMMIT)$/i.test(statement));
}

if (!process.argv.includes("--apply")) {
  throw new Error("Schema changes require the explicit --apply flag");
}
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be configured");
}

const sql = neon(process.env.DATABASE_URL);
const identity = await sql`SELECT current_database() AS database_name`;
if (identity[0]?.database_name !== "neondb") {
  throw new Error("Refusing to migrate: expected the isolated neondb database");
}

const existing = await sql`
  SELECT tablename FROM pg_tables WHERE schemaname = 'public'
`;
if (existing.some(row => !expectedTables.has(row.tablename))) {
  throw new Error("Refusing to migrate: the database contains an unrecognized public table");
}

const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");
const statements = splitSqlStatements(schema);
await sql.transaction(statements.map(statement => sql.query(statement)));

const applied = await sql`
  SELECT version FROM schema_migrations WHERE version = 1
`;
if (applied.length !== 1) throw new Error("Schema migration did not record version 1");
console.log(`Schema version 1 applied; ${statements.length} statements committed.`);
