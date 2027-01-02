#!/usr/bin/env bash
# Run from the repository root. Both servers have no network and no external volumes.
set -euo pipefail
umask 077
dir=$(mktemp -d)
containers=()
cleanup() {
  for c in "${containers[@]}"; do docker rm -fv "$c" >/dev/null; done
  rm -rf -- "$dir"
}
trap cleanup EXIT
for i in 0 1; do
  c=$(docker run -d --network none --pull never -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 -c listen_addresses='')
  containers+=("$c")
  for n in {1..60}; do
    if docker exec "$c" pg_isready -U postgres >/dev/null && docker exec "$c" sh -c 'test "$(cat /proc/1/comm)" = postgres'; then break; fi
    sleep 1
  done
done
src=${containers[0]}
dst=${containers[1]}
query() { docker exec -i "$1" psql -XqAt -v ON_ERROR_STOP=1 -U postgres -1; }
query "$src" < tests/legacy-baseline.sql
for unit in add-mentor-verification add-auth-limits postgres-hardening add-learning-activity; do
  query "$src" < "packages/db/prisma/$unit.sql"
done
query "$src" <<'SQL'
SHOW server_version;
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
INSERT INTO assignments(id,"lessonId",title,brief,rubric) VALUES ('b','lesson','Legacy','Practice','[]');
INSERT INTO submissions(id,"assignmentId","studentId","mediaId",status,"updatedAt")
 VALUES ('old','b','s','video','submitted',now());
INSERT INTO feedback(id,"submissionId","mentorId","rubricScores",freeform,"updatedAt")
 VALUES ('oldfeedback','old','m','{}','Earlier feedback',now());
SQL
snapshot() {
  query "$1" <<'SQL'
SELECT s.id,s."assignmentId",s."studentId",s."mediaId",s.status,s."submittedAt",s."createdAt",s."updatedAt",to_jsonb(f)
FROM submissions s LEFT JOIN feedback f ON f."submissionId"=s.id ORDER BY s.id;
SQL
}
snapshot "$src" > "$dir/before"
migration=packages/db/prisma/add-submission-attempts.sql
for i in 1 2; do
  query "$src" < "$migration"
  snapshot "$src" | cmp - "$dir/before"
done
verify() {
  query "$1" <<'SQL'
DO $$ BEGIN
  IF (SELECT count(*) FROM submissions WHERE "legacyReview" AND attempt=1)<>2
    OR (SELECT count(*) FROM submissions s JOIN feedback f ON f."submissionId"=s.id WHERE s.status<>'reviewed')<>1
    OR EXISTS(SELECT FROM evaluation_eligibility)
  THEN RAISE EXCEPTION 'unexpected legacy result'; END IF;
  BEGIN
    INSERT INTO submissions(id,"assignmentId","studentId",attempt,status,"updatedAt") VALUES ('third','a','s',3,'submitted',now());
    RAISE EXCEPTION 'third accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO submissions(id,"assignmentId","studentId",attempt,status,"updatedAt") VALUES ('repeat','a','s',2,'submitted',now());
    RAISE EXCEPTION 'legacy bypass';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SQL
}
verify "$src"
docker exec "$src" pg_dump -U postgres -Fc postgres > "$dir/backup"
sha256sum "$dir/backup" | cut -d' ' -f1
docker exec -i "$dst" pg_restore -U postgres -d postgres --single-transaction --exit-on-error < "$dir/backup"
verify "$dst"
snapshot "$dst" | cmp - "$dir/before"
for i in 0 1; do
  docker exec "${containers[i]}" pg_dump -U postgres --schema-only postgres | sed '/^\\restrict /d; /^\\unrestrict /d' > "$dir/$i"
done
cmp "$dir/0" "$dir/1"
echo 'PASS legacy snapshots, migration twice, constraints, independent PG17 restore and schema'
