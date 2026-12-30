// Separate because this requires a private cluster and an empty template database.
// See docs/phase-01-security.md for the role, socket and database prerequisites.
import { before, after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import bcrypt from 'bcryptjs'
import pg from 'pg'

const adminUrl = process.env.AUTH_TEST_ADMIN_URL
describe('restricted sessions on isolated PostgreSQL', { skip: !adminUrl }, () => {
  const password = randomUUID() + 'é'
  const suffix = randomUUID().replaceAll('-', '')
  const db = 'sf_test_' + suffix
  const backup = 'sf_backup_' + suffix
  const recovery = 'sf_restored_' + suffix
  const created = []
  const reviewer = 'reviewer_' + suffix
  const auditor = 'auditor_' + suffix
  const roles = []
  let root, operator, client, app, prisma, migration, backend, template
  const create = async (name, source) => {
    await root.query('CREATE DATABASE ' + name + ' TEMPLATE ' + source)
    created.push(name)
  }
  const connect = async (name, user = 'postgres') => {
    const connection = new pg.Client({ host: template.host, port: template.port, database: name, user })
    await connection.connect()
    return connection
  }
  const decide = verified => operator.query(`BEGIN;
    SET LOCAL skillflex.decision = '${verified ? 'review_renewed' : 'access_withdrawn'}';
    UPDATE mentor_profiles SET "isVerified"=${verified ? 'true' : 'false'} WHERE id='m'; COMMIT;`)
  const rows = async sql => (await operator.query(sql)).rows
  const snapshot = async () => {
    const tables = await rows("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1")
    const snapshot = []
    for (const { tablename } of tables) {
      assert.match(tablename, /^[a-z_]+$/)
      snapshot.push((await rows('SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) AS data FROM public."' + tablename + '" t'))[0].data)
    }
    return JSON.stringify(snapshot)
  }
  const apply = async () => operator.query('BEGIN; ' + migration + '\n COMMIT;')
  const request = async (action, status, token, payload) => {
    const res = await app.inject({
      method: action === 'me' ? 'GET' : 'POST', url: '/api/auth/' + action,
      headers: token ? { authorization: 'Bearer ' + token } : {}, payload,
    })
    assert.equal(res.statusCode, status, action + ' returned ' + res.statusCode)
    assert.ok(!/passwordHash|\$2[aby]\$/.test(res.body) && !res.body.includes(password))
    if (status !== 204) return res.json()
  }
  const login = async (id, status = 200, input = password) =>
    (await request('login', status, null, { email: id + '@example.test', password: input })).token
  const me = (token, status = 200) => request('me', status, token)
  const peer = () => {
    const child = fork(new URL('./session-peer.mjs', import.meta.url), [], {
      execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: { PATH: process.env.PATH, NODE_ENV: 'test', DATABASE_URL: process.env.DATABASE_URL,
        JWT_SECRET: process.env.JWT_SECRET, MEDIA_PROVIDER: 'local' },
    })
    return {
      async check(token, status) {
        const reply = once(child, 'message', { signal: AbortSignal.timeout(30000) })
        child.send(token)
        assert.equal((await reply)[0], status)
      },
      async close() {
        const done = once(child, 'exit')
        child.send(null)
        assert.equal((await done)[0], 0)
      },
    }
  }

  before(async () => {
    assert.equal(process.env.NODE_ENV, 'test')
    template = new pg.Client({ connectionString: adminUrl })
    assert.equal(template.database, 'phase8_auth')
    assert.equal(template.user, 'postgres')
    assert.match(template.host, /^\/tmp\/[a-zA-Z0-9._-]+$/)
    root = await connect('postgres')
    const isolated = await root.query("SELECT inet_server_addr() IS NULL AND current_setting('listen_addresses')='' AS isolated")
    assert.ok(isolated.rows[0].isolated)
    await create(db, 'phase8_auth')
    operator = await connect(db)
    assert.equal((await rows('SELECT count(*) FROM public.users'))[0].count, '0')
    migration = await readFile(new URL('../packages/db/prisma/add-auth-sessions.sql', import.meta.url), 'utf8')
    migration += '\n' + await readFile(new URL('../packages/db/prisma/add-security-audit.sql', import.meta.url), 'utf8')
    await operator.query(`
      CREATE SCHEMA extensions;
      CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
      DO $$ DECLARE r record; BEGIN
        FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
          EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',r.tablename);
        END LOOP;
      END $$;
      GRANT USAGE ON SCHEMA public TO sf8_login;
      GRANT SELECT, INSERT, UPDATE, DELETE ON auth_limits TO sf8_login;
      GRANT SELECT (id,"userId","isVerified","isAcceptingStudents") ON mentor_profiles TO sf8_login;
      CREATE POLICY sf6_limits ON auth_limits FOR ALL TO sf8_login USING (true) WITH CHECK (true);
      CREATE POLICY sf6_mentor ON mentor_profiles FOR SELECT TO sf8_login USING (true);
    `)
    const hash = await bcrypt.hash(password, 10)
    for (const id of ['student', 'mentor', 'pending', 'college_admin', 'platform_admin']) {
      const stored = id === 'mentor' ? hash.replace('$2a$', '$2b$') :
        id === 'college_admin' ? hash.replace('$2a$', '$2y$') : hash
      await operator.query(`INSERT INTO users(id,email,name,"passwordHash",role,"updatedAt")
        VALUES ($1,$2,$1,$3,$4,now())`, [id, id + '@example.test', stored, id === 'pending' ? 'mentor' : id])
    }
    await operator.query(`
      INSERT INTO organizations(id,name,slug,"updatedAt") VALUES ('org','Example','example',now());
      INSERT INTO org_memberships(id,"orgId","userId",role) VALUES ('admin','org','college_admin','college_admin');
      INSERT INTO student_profiles(id,"userId","preferredLanguages") VALUES ('s','student','["hi"]');
      INSERT INTO mentor_profiles(id,"userId",languages,skills,"isVerified")
        VALUES ('m','mentor','["en"]','[]',true), ('p','pending','[]','[]',false);
      INSERT INTO mentor_assignments(id,"studentId","mentorId") VALUES ('pair','s','m');
      INSERT INTO tracks(id,slug,title) VALUES ('t','example','Practice');
      INSERT INTO modules(id,"trackId",title) VALUES ('module','t','Speaking');
      INSERT INTO lessons(id,"moduleId",title) VALUES ('lesson','module','Introduction');
      INSERT INTO assignments(id,"lessonId",title,brief,rubric) VALUES ('a','lesson','Example','Practice','[]');
      INSERT INTO media_assets(id,kind,"ownerUserId",status) VALUES ('video','submission_video','student','ready');
      INSERT INTO submissions(id,"assignmentId","studentId","mediaId",status,"updatedAt")
        VALUES ('sub','a','s','video','reviewed',now());
      INSERT INTO feedback(id,"submissionId","mentorId","rubricScores",freeform,"updatedAt")
        VALUES ('f','sub','m','{}','Synthetic',now());
    `)
    backend = new URL('postgresql://sf8_login@localhost:' + template.port + '/' + db)
    backend.searchParams.set('host', template.host)
    Object.assign(process.env, { DATABASE_URL: backend.href, JWT_SECRET: randomUUID(), AUTH_LOGIN_FAILURES: '3',
      MEDIA_PROVIDER: 'local', JWT_EXPIRES_IN: '7d' })
    delete process.env.AUTH_TEST_ADMIN_URL
  })

  after(async () => {
    await app?.close()
    await prisma?.$disconnect()
    await client?.end()
    await operator?.end()
    for (const name of created.reverse()) await root.query('DROP DATABASE ' + name)
    for (const role of roles) await root.query('DROP ROLE ' + role)
    await root?.end()
  })

  it('rolls back, applies twice and recovers from an independent pre-migration copy', async () => {
    const initial = await snapshot()
    await operator.end()
    await create(backup, db)
    operator = await connect(db)
    await operator.query('BEGIN; ' + migration + '\n ROLLBACK;')
    assert.equal((await rows("SELECT to_regnamespace('sf_auth') AS n"))[0].n, null)
    assert.ok(initial === await snapshot())
    await apply()
    await apply()
    assert.ok(initial === await snapshot())
    await operator.end()
    await create(recovery, backup)
    operator = await connect(recovery)
    assert.equal((await rows("SELECT to_regnamespace('sf_auth') AS n"))[0].n, null)
    assert.ok(initial === await snapshot())
    await apply()
    assert.ok(initial === await snapshot())
    await operator.end()
    operator = await connect(db)
    client = await connect(db, 'sf8_login')
    ;({ prisma } = await import('@skillflex/db'))
    app = await (await import('../apps/api/src/app.ts')).buildApp()
  })

  it('keeps RLS, owner separation and the restricted execution surface', async () => {
    assert.equal((await rows("SELECT count(*) FROM pg_tables WHERE schemaname IN ('public','sf_auth') AND NOT rowsecurity"))[0].count, '0')
    assert.equal((await rows(`SELECT count(*) FROM pg_proc WHERE pronamespace='sf_auth'::regnamespace
      AND prosecdef AND proowner='skillflex_auth_owner'::regrole AND proconfig @> ARRAY['search_path=pg_catalog, pg_temp']
      AND NOT has_function_privilege('anon',oid,'execute') AND NOT has_function_privilege('authenticated',oid,'execute')`))[0].count,'4')
    for (const sql of ['SELECT "passwordHash" FROM users', 'SELECT * FROM users', "UPDATE users SET role='platform_admin'",
      'UPDATE mentor_profiles SET "isVerified"=true', 'DELETE FROM org_memberships', 'SELECT * FROM sf_auth.sessions',
      'DELETE FROM sf_auth.sessions', 'SET ROLE skillflex_auth_owner', 'CREATE ROLE sf8_unexpected',
      'CREATE TABLE sf_auth.bad(id int)', 'SELECT sf_auth.invalidate()']) {
      await assert.rejects(client.query(sql), { code: '42501' })
    }
  })

  it('authenticates four roles and rejects pending mentors, incorrect and unknown credentials', async () => {
    for (const role of ['student', 'mentor', 'college_admin', 'platform_admin']) {
      const token = await login(role)
      const profile = await me(token)
      assert.equal(profile.role, role)
      if (role === 'college_admin') assert.equal(profile.org.id, 'org')
      if (role === 'student') assert.deepEqual(profile.student.preferredLanguages, ['hi'])
      if (role === 'mentor') assert.deepEqual(profile.mentor.languages, ['en'])
      assert.equal('sid' in profile, false)
    }
    await login('platform_admin', 401, randomUUID())
    await login('pending', 403)
    await login('unknown', 401)
    await login('student', 400, 'a'.repeat(73))
    await login('student', 400, 'abc\0def')
  })

  it('revokes one session on both processes, after restart and after migration replay', async () => {
    const first = await login('student')
    const second = await login('student')
    await apply()
    await me(first)
    const [issued] = await rows("SELECT event_id FROM sf_audit.events WHERE kind='login' ORDER BY occurred_at DESC LIMIT 1")
    const other = peer()
    try {
      await other.check(first, 200)
      await request('logout', 204, first)
      await request('logout', 204, first)
      await me(first, 401)
      await other.check(first, 401)
      await other.check(second, 200)
    } finally { await other.close() }
    const restarted = peer()
    try {
      await restarted.check(first, 401)
      await restarted.check(second, 200)
      const retained = await operator.query('SELECT count(*) FROM sf_audit.events WHERE event_id=$1', [issued.event_id])
      assert.equal(retained.rows[0].count, '1')
      assert.equal((await rows("SELECT count(*) FROM sf_audit.events WHERE kind='logout' AND request_id IS NOT NULL"))[0].count, '1')
    } finally { await restarted.close() }
  })

  for (const [name, id, remove, restore] of [
    ['activation','student', `UPDATE users SET "isActive"=false WHERE id='student'`, `UPDATE users SET "isActive"=true WHERE id='student'`],
    ['administrator role','platform_admin', "UPDATE users SET role='student' WHERE id='platform_admin'", "UPDATE users SET role='platform_admin' WHERE id='platform_admin'"],
    ['mentor verification','mentor', `UPDATE mentor_profiles SET "isVerified"=false WHERE id='m'`, `UPDATE mentor_profiles SET "isVerified"=true WHERE id='m'`],
    ['membership','college_admin', "DELETE FROM org_memberships WHERE id='admin'", `INSERT INTO org_memberships(id,"orgId","userId",role) VALUES ('admin','org','college_admin','college_admin')`],
    ['email','mentor', "UPDATE users SET email='new@example.test' WHERE id='mentor'", "UPDATE users SET email='mentor@example.test' WHERE id='mentor'"],
    ['password','student', `UPDATE users SET "passwordHash"='disabled' WHERE id='student'`, null],
  ]) {
    it('requires fresh login after restoration of ' + name, async () => {
      const token = await login(id)
      await me(token)
      if (id === 'mentor' && name === 'mentor verification') await decide(false)
      else await operator.query(remove)
      await me(token, 401)
      if (name === 'activation' || name === 'password') await login(id, 401)
      if (name === 'mentor verification') await login(id, 403)
      if (name === 'mentor verification') await decide(true)
      else if (restore) await operator.query(restore)
      else await operator.query('UPDATE users SET "passwordHash"=$1 WHERE id=\'student\'', [await bcrypt.hash(password, 10)])
      await me(token, 401)
      await me(await login(id))
    })
  }

  it('rejects malformed, modified, expired, legacy and mismatched tokens and expired database sessions', async () => {
    const token = await login('student')
    const claims = app.jwt.decode(token)
    assert.equal(claims.exp - claims.iat, 604800)
    const { sid, exp, iat, ...legacy } = claims
    // fast-jwt derives exp from iat and the configured TTL, overriding a supplied exp.
    const expired = app.jwt.sign({ ...legacy, sid, iat: iat - 8 * 86400 })
    assert.ok(app.jwt.decode(expired).exp < Date.now() / 1000)
    for (const bad of ['invalid', token.slice(0,-5)+'abcde', app.jwt.sign(legacy),
      expired, app.jwt.sign({ ...legacy, sid, role: 'platform_admin' }),
      app.jwt.sign({ ...legacy, sid, sub: 'mentor' })]) await me(bad, 401)
    await request('logout', 401, 'invalid')
    await me(token)
    await operator.query('UPDATE sf_auth.sessions SET expires_at=now() WHERE id=$1', [sid])
    await me(token, 401)
  })

  it('serializes an in-flight sign-in with a committed change and preserves rolled-back sessions', async () => {
    const token = await login('mentor')
    await operator.query(`BEGIN; SET LOCAL skillflex.decision='access_withdrawn'; UPDATE mentor_profiles SET "isVerified"=false WHERE id='m'; ROLLBACK;`)
    await me(token)
    await client.query('BEGIN')
    try {
      const { rows: [row] } = await client.query('SELECT sf_auth.login($1,$2,60) AS minted',
        ['mentor@example.test', password])
      assert.ok(row.minted?.sid)
      const change = decide(false)
      await client.query('COMMIT')
      await change
      await decide(true)
      const check = await client.query('SELECT sf_auth.resolve($1,$2,false) IS NULL AS denied',
        [row.minted.sid, 'mentor'])
      assert.equal(check.rows[0].denied, true)
      await me(token, 401)
    } finally {
      await client.query('ROLLBACK')
    }
  })

  it('emits a bounded revocation event without including the affected account or its secrets', async () => {
    const token = await login('platform_admin')
    const events = []
    const collect = notice => { if (notice.message.startsWith('auth.invalidate')) events.push(notice.message) }
    operator.on('notice', collect)
    try {
      await operator.query(`BEGIN; SET LOCAL client_min_messages=log;
        UPDATE users SET "isActive"=false WHERE id='platform_admin';
        UPDATE users SET "isActive"=true WHERE id='platform_admin'; COMMIT;`)
    } finally {
      operator.off('notice', collect)
    }
    assert.equal(events.length, 2)
    assert.ok(events.every(message => /^auth\.invalidate source=users action=UPDATE count=\d+$/.test(message)))
    await me(token, 401)
  })

  it('retains the failed-account budget under the restricted login', async () => {
    for (let i = 0; i < 3; i++) await login('college_admin', 401, randomUUID())
    await login('college_admin', 429)
  })

  it('records committed security changes with operator identity and structured reasons', async () => {
    await assert.rejects(operator.query(`UPDATE mentor_profiles SET "isVerified"=true WHERE id='p'`), { code: '42501' })
    await operator.query(`BEGIN; SET LOCAL skillflex.decision='identity_verified';
      UPDATE mentor_profiles SET "isVerified"=true WHERE id='p'; COMMIT;`)
    const events = await rows('SELECT kind,actor_id,actor_role,target_id,reason,request_id FROM sf_audit.events')
    const kinds = new Set(events.map(e => e.kind))
    for (const kind of ['login','logout','login_failed','auth_limited','session_revoked','unverified_denied',
      'account_disabled','account_enabled','admin_removed','admin_restored','membership_added','membership_removed',
      'credential_changed','mentor_approved','mentor_revoked','mentor_reapproved']) assert.ok(kinds.has(kind), kind)
    assert.ok(events.some(e => e.kind === 'mentor_approved' && e.target_id === 'pending' &&
      e.actor_id === 'postgres' && e.actor_role === 'database_operator' && e.reason === 'identity_verified'))
    assert.ok(events.some(e => e.kind === 'mentor_reapproved' && e.reason === 'review_renewed'))
    assert.ok(events.some(e => e.kind === 'mentor_revoked' && e.reason === 'access_withdrawn'))
    assert.ok(events.some(e => e.kind === 'login' && e.request_id && e.actor_id === e.target_id))
  })

  it('separates a named mentor operator from a read-only auditor', async () => {
    for (const role of [reviewer, auditor]) {
      await root.query('CREATE ROLE ' + role + ' LOGIN')
      roles.push(role)
    }
    await operator.query(`
      GRANT skillflex_audit_reader TO ${auditor};
      GRANT USAGE ON SCHEMA public TO ${reviewer};
      GRANT SELECT (id), UPDATE ("isVerified") ON public.mentor_profiles TO ${reviewer};
      CREATE POLICY reviewer_read ON public.mentor_profiles FOR SELECT TO ${reviewer} USING (id='p');
      CREATE POLICY reviewer_change ON public.mentor_profiles FOR UPDATE TO ${reviewer}
        USING (id='p') WITH CHECK (id='p');
    `)
    const writer = await connect(db, reviewer)
    const reader = await connect(db, auditor)
    try {
      await assert.rejects(writer.query('SELECT * FROM sf_audit.events'), { code: '42501' })
      await assert.rejects(reader.query('DELETE FROM sf_audit.events'), { code: '42501' })
      for (const [verified, reason] of [[false, 'review_failed'], [true, 'review_renewed']]) {
        await writer.query(`BEGIN; SET LOCAL skillflex.decision='${reason}';
          UPDATE public.mentor_profiles SET "isVerified"=${verified} WHERE id='p'; COMMIT;`)
      }
      const found = await reader.query(`SELECT kind,reason FROM sf_audit.events
        WHERE actor_id=$1 AND target_id='pending' ORDER BY kind`, [reviewer])
      assert.deepEqual(found.rows, [
        { kind: 'mentor_reapproved', reason: 'review_renewed' },
        { kind: 'mentor_revoked', reason: 'review_failed' },
      ])
    } finally {
      await writer.end()
      await reader.end()
    }
  })

  it('blocks normal audit reads, mutations, privileged forgeries and disabling triggers', async () => {
    for (const sql of ['SELECT * FROM sf_audit.events', 'DELETE FROM sf_audit.events',
      "UPDATE sf_audit.events SET kind='login'", 'TRUNCATE sf_audit.events',
      "INSERT INTO sf_audit.events(kind,outcome) VALUES ('mentor_approved','success')",
      'SET ROLE skillflex_audit_owner', 'SET ROLE skillflex_audit_reader',
      'ALTER TABLE public.users DISABLE TRIGGER audit_users', 'SELECT sf_audit.capture()']) {
      await assert.rejects(client.query(sql), { code: '42501' })
    }
    const readers = await rows(`SELECT has_table_privilege('skillflex_audit_reader','sf_audit.events','SELECT') AS r,
      has_table_privilege('skillflex_audit_reader','sf_audit.events','DELETE') AS d,
      has_table_privilege('anon','sf_audit.events','SELECT') AS a,
      has_table_privilege('authenticated','sf_audit.events','SELECT') AS u`)
    assert.deepEqual(readers[0], { r: true, d: false, a: false, u: false })
  })

  it('limits failure storage and rejects injected metadata without persisting credentials', async () => {
    const marker = 'injected\nmarker'
    const deny = (code, resource) => client.query(
      'SELECT sf_audit.denied($1,NULL,$2,$3)', [code, resource, randomUUID()])
    for (const code of ['mentor_approved', marker, 'x'.repeat(10000)]) {
      await assert.rejects(deny(code, null), { code: '22023' })
    }
    await assert.rejects(deny('login_failed', marker), { code: '22023' })
    for (let i = 0; i < 50; i++) await deny('admin_denied', null)
    const samples = await rows("SELECT * FROM sf_audit.events WHERE kind='admin_denied'")
    assert.ok(samples.length >= 1 && samples.length <= 2)
    const token = await login('mentor')
    const bad = await app.inject({ url: '/api/auth/login', method: 'POST',
      headers: { 'request-id': 'untrusted-request-marker' },
      payload: { email: 'unknown@example.test', password: marker } })
    assert.equal(bad.statusCode, 401)
    const data = JSON.stringify(await rows('SELECT * FROM sf_audit.events'))
    for (const secret of [password, token, app.jwt.decode(token).sid, process.env.JWT_SECRET,
      'injected', 'untrusted-request-marker', '@example.test', '$2a$', 'postgresql:', 'https://']) {
      assert.ok(!data.includes(secret))
    }
  })

  it('rolls back the identity, session deletion and events on audit failure', async () => {
    const token = await login('mentor')
    const count = async () => (await rows('SELECT count(*) FROM sf_audit.events'))[0].count
    const before = await count()
    await operator.query(`ALTER TABLE sf_audit.events ADD CONSTRAINT test_failure
      CHECK (kind NOT IN ('session_revoked','mentor_revoked','account_disabled','admin_removed')) NOT VALID`)
    try {
      await assert.rejects(decide(false), { code: '23514' })
      await operator.query('ROLLBACK')
      await assert.rejects(operator.query(`UPDATE users SET "isActive"=false WHERE id='student'`), { code: '23514' })
      await assert.rejects(operator.query("UPDATE users SET role='student' WHERE id='platform_admin'"), { code: '23514' })
      const result = await app.inject({ url: '/api/auth/logout', method: 'POST',
        headers: { authorization: 'Bearer ' + token } })
      assert.ok(result.statusCode >= 500)
      await me(token)
      assert.equal(await count(), before)
      assert.equal((await rows("SELECT role FROM users WHERE id='platform_admin'"))[0].role, 'platform_admin')
      assert.ok((await rows(`SELECT "isActive" FROM users WHERE id='student'`))[0].isActive)
    } finally { await operator.query('ALTER TABLE sf_audit.events DROP CONSTRAINT test_failure') }
  })

  it('keeps authentication denial intact if the audit sink fails', async () => {
    await operator.query(`ALTER TABLE sf_audit.events ADD CONSTRAINT fail_denial
      CHECK (outcome <> 'denied') NOT VALID`)
    try {
      // Let the anonymous one-second suppression window expire so this hits the database.
      await new Promise(resolve => setTimeout(resolve, 1100))
      await login('sink-failure', 401, randomUUID())
    } finally { await operator.query('ALTER TABLE sf_audit.events DROP CONSTRAINT fail_denial') }
  })

  it('recovers the complete audit history from a separate database copy', async () => {
    const history = async () => JSON.stringify(await rows('SELECT * FROM sf_audit.events ORDER BY event_id'))
    const original = await history()
    await prisma.$disconnect()
    await client.end()
    client = undefined
    await operator.end()
    const copy = 'sf_history_' + suffix
    await create(copy, db)
    operator = await connect(copy)
    assert.ok(original === await history())
    await apply()
    assert.ok(original === await history())
  })
})
