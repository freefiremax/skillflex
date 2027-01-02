// Linux/WSL only. From the reconstructed repo, run in a clean shell.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
const pg = createRequire(resolve('packages/db/package.json'))('pg')
assert(process.platform === 'linux' && process.getuid() !== 0, 'Use an ordinary Linux/WSL user')
assert(!Object.keys(process.env).some(k=>/^(STAGING_|PG[A-Z]|DATABASE_URL|TEST_DATABASE_URL|JWT_SECRET|AUTH_TEST_ADMIN_URL|MIGRATION_TEST_DATABASE_URL)/.test(k)), 'Open a clean local shell without database or staging settings')
for (const d of ['.','apps/api','apps/web','packages/db','packages/db/prisma']) {
  for (const f of ['.env','.env.local','.env.test']) assert(!existsSync(join(d,f)), 'Use an isolated checkout without environment files')
}
const runOpts={stdio:['ignore','pipe','pipe'],encoding:'utf8',maxBuffer:32*1024*1024}
const bin=process.argv[2] || execFileSync('pg_config',['--bindir'],runOpts).trim()
const bootstrap = readFileSync(new URL('./legacy-baseline.sql',import.meta.url),'utf8')
const read = name=>readFileSync('packages/db/prisma/'+name+'.sql','utf8')
const sock=mkdtempSync('/tmp/sf9.'), data=join(sock,'db'), port=55409
const env={PATH:process.env.PATH,HOME:sock,LANG:'C',NODE_ENV:'test',JWT_SECRET:randomUUID(),MEDIA_PROVIDER:'local',SF_LOCAL_FIXTURES:'1'}
const url=(user,db)=>['postgresql:', '', user+'@localhost:'+port, db+'?host='+sock].join('/')
const pgRun=(name,args)=>execFileSync(join(bin,name),args,{...runOpts,env})
async function sql(database,query) {
  const client=new pg.Client({host:sock,port,user:'postgres',database,ssl:false})
  await client.connect()
  try {
    const r=await client.query("SELECT inet_server_addr() IS NULL AND current_setting('listen_addresses')='' AS ok")
    assert.equal(r.rows[0].ok,true)
    await client.query(query)
  } finally { await client.end() }
}
function suite(name,files,extra,count) {
  const r=spawnSync(process.execPath,['--import','tsx','--test','--test-reporter=tap','--test-concurrency=1',...files],{...runOpts,env:{...env,...extra},timeout:240000})
  const totals=Object.fromEntries([...r.stdout.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$/gm)].map(m=>[m[1],Number(m[2])]))
  console.log(name,JSON.stringify(totals),'exit',r.status)
  if(r.status!==0) for(const s of r.stdout.matchAll(/^ *not ok (\d+) - (.{1,130})$/gm)) console.error('Failed test number',s[1])
  assert.equal(r.status,0)
  assert.deepEqual(totals,{tests:count,pass:count,fail:0,cancelled:0,skipped:0,todo:0})
}
let phase='initialize private cluster'
try {
  console.log(pgRun('postgres',['--version']).trim())
  pgRun('initdb',['-D',data,'-U','postgres','-A','trust','--encoding=UTF8','--locale=C'])
  pgRun('pg_ctl',['-D',data,'-l',join(sock,'local.log'),'-o',"-c listen_addresses='' -k "+sock+" -p "+port,'-w','start'])
  phase='local roles'
  await sql('postgres','CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE skillflex_auth_owner NOLOGIN NOINHERIT; CREATE ROLE skillflex_auth_api NOLOGIN NOINHERIT; CREATE ROLE skillflex_audit_owner NOLOGIN NOINHERIT; CREATE ROLE skillflex_audit_reader NOLOGIN NOINHERIT; CREATE ROLE sf8_login LOGIN IN ROLE skillflex_auth_api; CREATE ROLE sf9 LOGIN IN ROLE skillflex_auth_api;')
  for(const name of ['phase_migrations','phase8_auth']) {
    phase='baseline '+name
    await sql('postgres','CREATE DATABASE '+name)
    await sql(name,bootstrap)
  }
  for (const f of ['add-mentor-verification','add-auth-limits','postgres-hardening','add-learning-activity']){
    phase=f
    await sql('phase8_auth','BEGIN;\n'+read(f)+'\nCOMMIT;')
  }
  phase='business template'
  await sql('postgres','CREATE DATABASE phase_tests TEMPLATE phase8_auth')
  await sql('phase_tests',"CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions; DO $$ DECLARE r record; BEGIN FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename); END LOOP; END $$; GRANT USAGE ON SCHEMA public TO sf9; GRANT SELECT,INSERT,UPDATE,DELETE ON auth_limits TO sf9; CREATE POLICY sf9_limits ON auth_limits FOR ALL TO sf9 USING (true) WITH CHECK (true);")
  for(const f of ['add-auth-sessions','add-security-audit','add-submission-attempts','add-submission-attempts','add-support-idempotency','restricted-business']){
    phase=f
    await sql('phase_tests','BEGIN;\n'+(f==='restricted-business'?readFileSync('tests/restricted-business.sql','utf8'):read(f))+'\nCOMMIT;')
  }
  phase='semester price default and legacy preservation'
  await sql('phase_tests',`BEGIN;
    INSERT INTO organizations (id,name,slug,"updatedAt") VALUES ('legacy','Legacy','legacy',now());
    INSERT INTO subscriptions (id,"orgId",seats,"pricePerSeat") VALUES
      ('old','legacy',3,50000), ('unknown','legacy',2,NULL);
    CREATE TEMP TABLE original_prices AS SELECT * FROM subscriptions;
    ${read('set-semester-price')}
    ${read('set-semester-price')}
    DO $$ BEGIN
      IF EXISTS (SELECT * FROM original_prices EXCEPT SELECT * FROM subscriptions)
        OR EXISTS (SELECT * FROM subscriptions EXCEPT SELECT * FROM original_prices)
      THEN RAISE EXCEPTION 'Existing subscriptions changed'; END IF;
    END $$;
    ROLLBACK;`)
  await sql('phase_tests',read('set-semester-price'))
  const business={DATABASE_URL:url('sf9','phase_tests'),TEST_DATABASE_URL:url('sf9','phase_tests')}
  phase='business'
  suite(phase,['tests/business-boundaries.test.mjs'],business,1)
  phase='legacy'
  suite(phase,['tests/migrations.test.mjs'],{MIGRATION_TEST_DATABASE_URL:url('postgres','phase_migrations')},1)
  phase='main'
  suite(phase,['apps/api/src/modules/activity/integration.test.ts','apps/api/src/modules/activity/timing.test.ts','tests/security.test.mjs','tests/edge.test.mjs','tests/scoring.test.mjs','tests/demo-credentials.test.mjs','tests/design-tokens.test.mjs'],business,53)
  phase='sessions'
  suite(phase,['tests/auth-sessions.test.mjs'],{AUTH_TEST_ADMIN_URL:url('postgres','phase8_auth')},21)
  console.log('76 passed on local synthetic fixtures')
} catch(e) {
  console.error('Stopped at',phase,'code',String(e.code||e.status||'error').slice(0,15))
  process.exitCode=1
} finally {
  if (existsSync(join(data,'postmaster.pid'))) pgRun('pg_ctl',['-D',data,'-m','fast','-w','stop'])
  assert(!existsSync(join(data,'postmaster.pid')) && /^\/tmp\/sf9\.[a-zA-Z0-9]{6}$/.test(sock))
  rmSync(sock,{recursive:true})
  console.log('Temporary private cluster removed')
}
