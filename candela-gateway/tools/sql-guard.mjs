// Read-only guard for the approved Candela queries. The gateway only ever reads: this checks that a .sql file holds nothing but
// DECLARE / SET / WITH / SELECT statements and none of the keywords below. It guards against mistakes. The real protection is the
// Windows account's permissions on the database (db_datareader only); see candela-gateway/README.md.
// Keep the keyword list identical to Gateway.ps1 ($script:ForbiddenSql).
export const FORBIDDEN =
  /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|EXEC|EXECUTE|GRANT|REVOKE|DENY|INTO|BACKUP|RESTORE|SHUTDOWN|OPENROWSET|OPENQUERY|OPENDATASOURCE|BULK|WAITFOR|DBCC|KILL|USE|RECONFIGURE)\b|\b(xp|sp)_\w+/i;

export function stripNoise(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/'([^']|'')*'/g, "''");
}

export function checkReadOnly(sql) {
  const problems = [];
  const clean = stripNoise(sql);
  const bad = clean.match(FORBIDDEN);
  if (bad) problems.push(`forbidden keyword: ${bad[0]}`);
  for (const stmt of clean.split(';')) {
    const t = stmt.trim();
    if (t === '') continue;
    if (!/^(DECLARE|SET|WITH|SELECT)\b/i.test(t))
      problems.push(`statement does not start with DECLARE, SET, WITH or SELECT: ${t.slice(0, 40)}`);
  }
  return problems;
}
