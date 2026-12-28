// Run separately against an empty local instance of the pre-Phase 01 schema.
// Everything, including the fixtures and DDL, is rolled back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import pg from 'pg'

const url = process.env.MIGRATION_TEST_DATABASE_URL
test('legacy rows survive Phase 01, rollback, recovery and repeated application', { skip: !url }, async () => {
  assert.equal(process.env.NODE_ENV, 'test')
  const db = new pg.Client({ connectionString: url })
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(db.host) || db.host.startsWith('/tmp/'))
  assert.equal(db.database, 'phase_migrations')
  const sql = file => readFile(new URL('../packages/db/prisma/' + file + '.sql', import.meta.url), 'utf8')
  const mentor = await sql('add-mentor-verification')
  const counters = await sql('add-auth-limits')
  const query = text => db.query(text)
  const rows = async text => (await query(text)).rows
  await db.connect()
  try {
    await query("BEGIN; SET LOCAL lock_timeout = '2s'")
    assert.deepEqual(await rows('SELECT id FROM users LIMIT 1'), [])
    const legacy = async () => {
      assert.deepEqual(await rows("SELECT to_regclass('public.auth_limits') AS table_name"), [{ table_name: null }])
      assert.deepEqual(await rows(`SELECT column_name FROM information_schema.columns
        WHERE table_schema='public' AND table_name='mentor_profiles' AND column_name='isVerified'`), [])
    }
    await legacy()
    await query(`
      INSERT INTO users(id,email,name,"passwordHash",role,"updatedAt")
        SELECT u, u || '@example.test', u, 'disabled', u, now()
        FROM unnest(ARRAY['mentor','student','college_admin','platform_admin']) AS u;
      INSERT INTO organizations(id,name,slug,"updatedAt") VALUES ('org','Example','example',now());
      INSERT INTO org_memberships(id,"orgId","userId",role)
        VALUES ('admin','org','college_admin','college_admin'), ('member','org','student','student');
      INSERT INTO mentor_profiles(id,"userId",languages,skills,"isAcceptingStudents")
        VALUES ('m','mentor','["hi"]','[]',false);
      INSERT INTO student_profiles(id,"userId","preferredLanguages") VALUES ('s','student','["hi"]');
      INSERT INTO mentor_assignments(id,"studentId","mentorId") VALUES ('pair','s','m');
      INSERT INTO media_assets(id,kind,"ownerUserId",status) VALUES ('video','submission_video','student','ready');
      INSERT INTO tracks(id,slug,title) VALUES ('t','example','Practice');
      INSERT INTO modules(id,"trackId",title) VALUES ('module','t','Speaking');
      INSERT INTO lessons(id,"moduleId",title) VALUES ('lesson','module','Introduction');
      INSERT INTO assignments(id,"lessonId",title,brief,rubric) VALUES ('a','lesson','Example','Practice','[]');
      INSERT INTO submissions(id,"assignmentId","studentId","mediaId",status,"updatedAt")
        VALUES ('sub','a','s','video','reviewed',now());
      INSERT INTO feedback(id,"submissionId","mentorId","rubricScores",freeform,"updatedAt")
        VALUES ('f','sub','m','{}','Feedback retained',now());
    `)
    const snapshot = async () => {
      const result = {}
      for (const table of ['users','organizations','org_memberships','student_profiles',
        'mentor_profiles','mentor_assignments','submissions','feedback','media_assets']) {
        result[table] = await rows(`SELECT to_jsonb(t) - 'isVerified' AS original FROM ${table} t ORDER BY id`)
      }
      return result
    }
    const original = await snapshot()
    await query('SAVEPOINT baseline')
    await query('ALTER TABLE mentor_profiles ADD COLUMN "isVerified" boolean DEFAULT true')
    await assert.rejects(query(mentor), /incompatible mentor_profiles/)
    await query('ROLLBACK TO baseline')
    await query(mentor)
    await query('CREATE TABLE auth_limits(key text)')
    await assert.rejects(query(counters), /incompatible auth_limits/)
    await query('ROLLBACK TO baseline')
    await legacy()
    assert.deepEqual(await snapshot(), original)
    await query(mentor)
    await query(counters)
    assert.deepEqual(await rows('SELECT "isVerified" FROM mentor_profiles'), [{ isVerified: false }])
    await query(`UPDATE mentor_profiles SET "isVerified"=true WHERE id='m';
      INSERT INTO auth_limits VALUES ('window', 2, now() + interval '1 minute')`)
    await query(mentor)
    await query(counters)
    assert.deepEqual(await rows('SELECT "isVerified" FROM mentor_profiles'), [{ isVerified: true }])
    assert.deepEqual(await rows('SELECT attempts FROM auth_limits'), [{ attempts: 2 }])
    assert.deepEqual(await snapshot(), original)
    await query('SET LOCAL ROLE pg_read_all_data')
    assert.deepEqual(await rows('SELECT * FROM auth_limits'), [])
    await query('RESET ROLE; ROLLBACK TO baseline')
    await legacy()
    assert.deepEqual(await snapshot(), original)
  } finally {
    await query('ROLLBACK')
    await db.end()
  }
})
