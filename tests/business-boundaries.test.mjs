// Run separately on the disposable Step 9 cluster after restricted-business.sql.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

test('business login cannot administer identities, sessions, audit history or schema', async () => {
  assert.equal(process.env.NODE_ENV, 'test')
  const connectionString = process.env.TEST_DATABASE_URL
  assert.match(connectionString, /^postgresql:\/\/sf9@localhost:55409\/phase_tests\?host=\/tmp\/sf9\.[a-zA-Z0-9]+$/)
  const client = new pg.Client({ connectionString })
  await client.connect()
  try {
    const { rows: [role] } = await client.query(`SELECT current_user AS name, NOT (rolsuper OR rolcreaterole
      OR rolcreatedb OR rolbypassrls) AND inet_server_addr() IS NULL AS restricted
      FROM pg_roles WHERE rolname=current_user`)
    assert.deepEqual(role, { name: 'sf9', restricted: true })
    for (const sql of [
      'SELECT "passwordHash" FROM users', 'SELECT * FROM sf_auth.sessions',
      "UPDATE users SET role='platform_admin'", 'UPDATE users SET "isActive"=true',
      'UPDATE subscriptions SET "pricePerSeat"=1',
      'INSERT INTO subscriptions ("pricePerSeat") VALUES (1)',
      'UPDATE mentor_profiles SET "isVerified"=true',
      "UPDATE org_memberships SET role='college_admin'",
      'SELECT * FROM public.evaluation_eligibility', 'UPDATE submissions SET "mediaId"=NULL',
      'UPDATE submissions SET attempt=1', 'UPDATE submissions SET "legacyReview"=false',
      'DELETE FROM attendance_decision_audits', 'DELETE FROM consent_records',
      'DELETE FROM media_assets', 'UPDATE feedback SET freeform=NULL',
      'CREATE TABLE public.sf9_probe(id text)', 'SET ROLE skillflex_auth_owner',
      `INSERT INTO users(id,name,email,"passwordHash",role,"updatedAt")
         VALUES ('probe','probe','probe@example.test','disabled','platform_admin',now())`,
      `INSERT INTO org_memberships(id,"orgId","userId",role) VALUES ('probe','x','x','college_admin')`,
      `INSERT INTO mentor_profiles(id,"userId",languages,skills,"isVerified") VALUES ('probe','x','[]','[]',true)`,
    ]) {
      await client.query('BEGIN')
      try { await assert.rejects(client.query(sql), { code: '42501' }) }
      finally { await client.query('ROLLBACK') }
    }
  } finally { await client.end() }
})
