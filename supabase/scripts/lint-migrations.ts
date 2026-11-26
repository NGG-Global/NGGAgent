/**
 * Static safety check for the ngg_simulation migrations. It does not replace human
 * review; it makes the most dangerous mistakes impossible to commit:
 *   - any statement that targets an object outside the ngg_simulation namespace,
 *     apart from the reviewed exceptions below;
 *   - destructive or project-wide statements (DROP, TRUNCATE, ALTER SYSTEM, extensions,
 *     database settings, global default privileges, ownership changes);
 *   - SECURITY DEFINER functions without a pinned search_path, and dynamic SQL;
 *   - restrictive storage policies (they live in supabase/optional, applied by decision).
 *
 * Usage: node scripts/lint-migrations.ts [files...]   (defaults to migrations/*.sql)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface LintFinding {
  file: string;
  statement: number;
  rule: string;
  excerpt: string;
}

/** Splits SQL into top-level statements, keeping dollar-quoted bodies intact. */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let i = 0;
  while (i < sql.length) {
    const rest = sql.slice(i);
    if (rest.startsWith('--')) {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end + 1;
      current += '\n';
      continue;
    }
    if (rest.startsWith('/*')) {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? sql.length : end + 2;
      current += ' ';
      continue;
    }
    const dollar = /^\$[A-Za-z_]*\$/.exec(rest);
    if (dollar) {
      const tag = dollar[0];
      const end = sql.indexOf(tag, i + tag.length);
      const stop = end === -1 ? sql.length : end + tag.length;
      current += sql.slice(i, stop);
      i = stop;
      continue;
    }
    const char = sql.charAt(i);
    if (char === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") break;
        else j += 1;
      }
      current += sql.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (char === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      i += 1;
      continue;
    }
    current += char;
    i += 1;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

const NGG = 'ngg_simulation';
const NGG_OBJECT = String.raw`ngg_simulation\.[a-z_][a-z0-9_]*`;
const NGG_BUCKETS = /bucket_id in \('ngg-simulation-knowledge', 'ngg-simulation-assets'\)/;

/** Removes dollar-quoted bodies so header rules do not inspect function code. */
function header(statement: string): string {
  return statement.replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, '$$BODY$$');
}

function bodies(statement: string): string[] {
  return [...statement.matchAll(/\$([A-Za-z_]*)\$([\s\S]*?)\$\1\$/g)].map(
    (match) => match[2] ?? '',
  );
}

type Rule = { name: string; test: (head: string, full: string) => boolean };

const FORBIDDEN: Rule[] = [
  { name: 'no DROP in migrations', test: (h) => /^\s*drop\b/i.test(h) },
  { name: 'no TRUNCATE', test: (h) => /\btruncate\b/i.test(h) },
  { name: 'no ALTER SYSTEM / DATABASE', test: (h) => /^\s*alter\s+(system|database)\b/i.test(h) },
  { name: 'no extensions', test: (h) => /^\s*(create|alter|drop)\s+extension\b/i.test(h) },
  { name: 'no ownership transfers', test: (h) => /\bowner\s+to\b|\breassign\s+owned\b/i.test(h) },
  { name: 'no RESET or global SET', test: (h) => /^\s*(set|reset)\s/i.test(h) },
  {
    name: 'default privileges must be scoped to schema ngg_simulation',
    test: (h) =>
      /^\s*alter\s+default\s+privileges\b/i.test(h) && !/\bin\s+schema\s+ngg_simulation\b/i.test(h),
  },
  {
    name: 'no restrictive policies in standard migrations',
    test: (h) => /\bas\s+restrictive\b/i.test(h),
  },
  {
    name: 'SECURITY DEFINER requires search_path pinned to empty',
    test: (h) => /\bsecurity\s+definer\b/i.test(h) && !/\bset\s+search_path\s*=\s*''/i.test(h),
  },
  {
    name: 'no dynamic SQL in function bodies',
    test: (_h, full) =>
      bodies(full).some((body) => /\bexecute\s+(format|'|\w+\s*\|\|)/i.test(body)),
  },
  {
    name: 'function bodies may only reference ngg_simulation, pg_catalog and auth.uid()',
    test: (_h, full) =>
      bodies(full).some((body) =>
        /\b(public|storage|auth|extensions|vault|realtime|graphql|graphql_public|net|cron|supabase_functions|supabase_migrations)\.(?!uid\(\))/i.test(
          body.replace(/auth\.uid\(\)/gi, ''),
        ),
      ),
  },
];

/** Every statement must match one of these shapes. */
const ALLOWED: { name: string; pattern: RegExp; extra?: (head: string) => boolean }[] = [
  { name: 'create schema', pattern: new RegExp(`^create schema ${NGG}$`, 'i') },
  {
    name: 'comment',
    pattern: new RegExp(
      `^comment on (schema ${NGG}|role ${NGG}_[a-z_]+|table ${NGG_OBJECT}|function ${NGG_OBJECT})\\b`,
      'i',
    ),
  },
  { name: 'create role', pattern: new RegExp(`^create role ${NGG}_[a-z_]+ nologin\\b`, 'i') },
  {
    name: 'alter own role',
    pattern: new RegExp(
      `^alter role ${NGG}_[a-z_]+ (connection limit \\d+|set [a-z_]+ = '[^']*')$`,
      'i',
    ),
  },
  { name: 'create table', pattern: new RegExp(`^create table ${NGG_OBJECT}\\s*\\(`, 'i') },
  { name: 'alter own table', pattern: new RegExp(`^alter table ${NGG_OBJECT}\\s`, 'i') },
  {
    name: 'create index',
    pattern: new RegExp(`^create (unique )?index [a-z0-9_]+ on ${NGG_OBJECT}\\b`, 'i'),
  },
  { name: 'create function', pattern: new RegExp(`^create function ${NGG_OBJECT}\\(`, 'i') },
  {
    name: 'create trigger',
    pattern: new RegExp(
      `^create trigger [a-z0-9_]+ (before|after) [a-z ,_]+ on ${NGG_OBJECT}\\b`,
      'i',
    ),
  },
  {
    name: 'ledger and limits rows',
    pattern: new RegExp(`^insert into ${NGG}\\.(schema_migrations|app_limits)\\b`, 'i'),
  },
  {
    name: 'revoke within schema',
    pattern: new RegExp(
      `^revoke [a-z, ]+ on (schema ${NGG}|all (tables|sequences|functions) in schema ${NGG}|function ${NGG_OBJECT}\\([^)]*\\)) from [a-z_, ]+$`,
      'i',
    ),
  },
  {
    name: 'grant to the API role',
    pattern: new RegExp(
      `^grant [a-z_, ()\\s]+ on (schema ${NGG}|${NGG_OBJECT}|function [\\s\\S]+) to ${NGG}_api$`,
      'i',
    ),
    extra: (h) =>
      !/\bon\s+function\b/i.test(h) ||
      [...h.matchAll(/([a-z_]+)\.[a-z_]+\(/gi)].every((m) => m[1] === NGG),
  },
  {
    name: 'storage grant to authenticated',
    pattern: new RegExp(
      `^grant (usage on schema ${NGG}|execute on function ${NGG}\\.storage_object_access\\(text, text, text\\)) to authenticated$`,
      'i',
    ),
  },
  {
    name: 'policy on an NGG table',
    pattern: new RegExp(
      `^create policy [a-z0-9_]+ on ${NGG_OBJECT} for (select|insert|update|delete|all) to ${NGG}_api\\b`,
      'i',
    ),
  },
  {
    name: 'NGG policy on storage.objects',
    pattern:
      /^create policy ngg_simulation_objects_[a-z]+ on storage\.objects\s+for (select|insert|delete) to authenticated\b/i,
    extra: (h) => NGG_BUCKETS.test(h),
  },
];

const ALLOWED_FOREIGN_REFERENCE = /references auth\.users \(id\) on delete cascade/i;

/** Guard blocks may only read the catalog and raise; they never change anything. */
const GUARD = /^do\s+\$guard\$/i;
const GUARD_WRITES =
  /\b(insert|update|delete|create|alter|drop|grant|revoke|truncate|execute|perform|set_config)\b/i;

export function lintSql(sql: string, file: string): LintFinding[] {
  const findings: LintFinding[] = [];
  splitStatements(sql).forEach((statement, index) => {
    const head = header(statement).replace(/\s+/g, ' ').trim();
    const excerpt = head.slice(0, 120);
    if (GUARD.test(statement)) {
      // String literals (error messages) are ignored; the code around them must not write.
      if (
        bodies(statement).some((body) => GUARD_WRITES.test(body.replace(/'(?:[^']|'')*'/g, "''")))
      ) {
        findings.push({
          file,
          statement: index + 1,
          rule: 'guard blocks must be read-only',
          excerpt,
        });
      }
      return;
    }
    for (const rule of FORBIDDEN) {
      if (rule.test(head, statement))
        findings.push({ file, statement: index + 1, rule: rule.name, excerpt });
    }
    const allowed = ALLOWED.find(
      (rule) => rule.pattern.test(head) && (!rule.extra || rule.extra(head)),
    );
    if (!allowed) {
      findings.push({
        file,
        statement: index + 1,
        rule: 'statement is not on the reviewed allow-list',
        excerpt,
      });
    }
    // Outside the schema, only auth.users (one cascading key) and storage.objects policies are referenced.
    const foreign = [
      ...head.matchAll(
        /\b(public|auth|storage|extensions|vault|realtime|graphql|graphql_public|cron|net)\.[a-z_]+/gi,
      ),
    ]
      .map((m) => m[0].toLowerCase())
      .filter(
        (ref) =>
          ref !== 'auth.uid' &&
          ref !== 'storage.objects' &&
          ref !== 'storage.buckets' &&
          ref !== 'auth.users',
      );
    if (foreign.length > 0) {
      findings.push({
        file,
        statement: index + 1,
        rule: `references objects outside ngg_simulation: ${foreign.join(', ')}`,
        excerpt,
      });
    }
    if (/\bauth\.users\b/i.test(head) && !ALLOWED_FOREIGN_REFERENCE.test(head)) {
      findings.push({
        file,
        statement: index + 1,
        rule: 'auth.users may only be referenced by a cascading foreign key',
        excerpt,
      });
    }
    if (/\bstorage\.buckets\b/i.test(head)) {
      findings.push({
        file,
        statement: index + 1,
        rule: 'storage.buckets may only be read by guard blocks',
        excerpt,
      });
    }
  });
  return findings;
}

function main(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  const files =
    args.length > 0
      ? args
      : readdirSync(join(root, 'migrations'))
          .filter((name) => name.endsWith('.sql'))
          .sort()
          .map((name) => join(root, 'migrations', name));
  const findings = files.flatMap((file) => lintSql(readFileSync(file, 'utf8'), basename(file)));
  for (const finding of findings) {
    console.error(`${finding.file} #${finding.statement}: ${finding.rule}\n    ${finding.excerpt}`);
  }
  if (findings.length > 0) {
    console.error(`\n${findings.length} migration safety finding(s).`);
    process.exit(1);
  }
  console.warn(`Migration safety check passed: ${files.length} file(s).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
