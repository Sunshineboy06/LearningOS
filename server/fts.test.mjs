// @vitest-environment node
import { DatabaseSync } from 'node:sqlite';
import { it, expect } from 'vitest';

it('indexes Chinese substrings and English with FTS5 trigram', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("CREATE VIRTUAL TABLE docs USING fts5(body, tokenize='trigram')");
    db.prepare('INSERT INTO docs VALUES (?)').run('微积分基本定理 Calculus');
    const query = db.prepare('SELECT count(*) AS n FROM docs WHERE docs MATCH ?');
    for (const term of ['积分基','calculus']) expect(query.get(term).n).toBe(1);
  } finally { db.close(); }
});
