-- Synthetic verification only. Apply in a transaction on a fresh socket-only test database.
DO $$ BEGIN
  IF current_database() <> 'phase_tests' OR current_setting('listen_addresses') <> '' OR inet_server_addr() IS NOT NULL
    OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sf9' AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
    OR EXISTS (SELECT FROM pg_tables WHERE schemaname='public' AND NOT rowsecurity)
  THEN RAISE EXCEPTION 'Requires isolated RLS test database'; END IF;
END $$;

GRANT SELECT ("id", "name", "slug", "state", "city", "createdAt", "updatedAt") ON public.organizations TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.organizations;
CREATE POLICY sf9_select ON public.organizations FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "name", "slug", "city", "state", "updatedAt", "createdAt") ON public.organizations TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.organizations;
CREATE POLICY sf9_insert ON public.organizations FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "orgId", "userId", "role", "createdAt") ON public.org_memberships TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.org_memberships;
CREATE POLICY sf9_select ON public.org_memberships FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "orgId", "userId", "role", "createdAt") ON public.org_memberships TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.org_memberships;
CREATE POLICY sf9_insert ON public.org_memberships FOR INSERT TO sf9 WITH CHECK (role='student' AND EXISTS (SELECT 1 FROM public.users u WHERE u.id="userId" AND u.role='student'));

GRANT SELECT ("id", "orgId", "name", "year", "createdAt") ON public.cohorts TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.cohorts;
CREATE POLICY sf9_select ON public.cohorts FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "orgId", "name", "year", "createdAt") ON public.cohorts TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.cohorts;
CREATE POLICY sf9_insert ON public.cohorts FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "orgId", "seats", "status", "pricePerSeat", "startsAt", "endsAt") ON public.subscriptions TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.subscriptions;
CREATE POLICY sf9_select ON public.subscriptions FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "orgId", "seats", "status", "startsAt") ON public.subscriptions TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.subscriptions;
CREATE POLICY sf9_insert ON public.subscriptions FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "name", "email", "isActive", "role") ON public.users TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.users;
CREATE POLICY sf9_select ON public.users FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "email", "name", "passwordHash", "role", "updatedAt", "createdAt", "isActive") ON public.users TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.users;
CREATE POLICY sf9_insert ON public.users FOR INSERT TO sf9 WITH CHECK (role IN ('student','mentor') AND "isActive");

GRANT SELECT ("id", "userId", "cohortId", "preferredLanguages", "yearOfStudy", "branch") ON public.student_profiles TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.student_profiles;
CREATE POLICY sf9_select ON public.student_profiles FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "userId", "preferredLanguages") ON public.student_profiles TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.student_profiles;
CREATE POLICY sf9_insert ON public.student_profiles FOR INSERT TO sf9 WITH CHECK (EXISTS (SELECT 1 FROM public.users u WHERE u.id="userId" AND u.role='student'));

GRANT SELECT ("id", "userId", "headline", "bio", "languages", "skills", "maxActiveStudents", "ratePerSession", "isVerified", "isAcceptingStudents", "createdAt") ON public.mentor_profiles TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.mentor_profiles;
CREATE POLICY sf9_select ON public.mentor_profiles FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "userId", "isVerified", "languages", "skills", "createdAt", "maxActiveStudents", "isAcceptingStudents") ON public.mentor_profiles TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.mentor_profiles;
CREATE POLICY sf9_insert ON public.mentor_profiles FOR INSERT TO sf9 WITH CHECK (NOT "isVerified" AND EXISTS (SELECT 1 FROM public.users u WHERE u.id="userId" AND u.role='mentor'));
GRANT UPDATE ("headline", "bio", "languages", "skills", "maxActiveStudents", "isAcceptingStudents") ON public.mentor_profiles TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.mentor_profiles;
CREATE POLICY sf9_update ON public.mentor_profiles FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("id", "slug", "title", "description", "order", "isPublished", "createdAt") ON public.tracks TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.tracks;
CREATE POLICY sf9_select ON public.tracks FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "slug", "title", "description", "order", "isPublished", "createdAt") ON public.tracks TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.tracks;
CREATE POLICY sf9_insert ON public.tracks FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "trackId", "title", "summary", "order") ON public.modules TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.modules;
CREATE POLICY sf9_select ON public.modules FOR SELECT TO sf9 USING (true);

GRANT SELECT ("id", "moduleId", "title", "summary", "order", "durationSeconds") ON public.lessons TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.lessons;
CREATE POLICY sf9_select ON public.lessons FOR SELECT TO sf9 USING (true);

GRANT SELECT ("id", "lessonId", "language", "mediaId") ON public.lesson_assets TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.lesson_assets;
CREATE POLICY sf9_select ON public.lesson_assets FOR SELECT TO sf9 USING (true);

GRANT SELECT ("id", "lessonId", "title", "brief", "rubric", "maxDurationSeconds", "weekOf", "isPublished", "createdAt") ON public.assignments TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.assignments;
CREATE POLICY sf9_select ON public.assignments FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "lessonId", "title", "brief", "rubric", "maxDurationSeconds", "weekOf", "isPublished", "createdAt") ON public.assignments TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.assignments;
CREATE POLICY sf9_insert ON public.assignments FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("attempt", "legacyReview", "id", "assignmentId", "studentId", "mediaId", "status", "note", "submittedAt", "createdAt", "updatedAt") ON public.submissions TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.submissions;
CREATE POLICY sf9_select ON public.submissions FOR SELECT TO sf9 USING (true);
GRANT INSERT ("attempt", "id", "assignmentId", "studentId", "mediaId", "note", "status", "submittedAt", "updatedAt", "createdAt") ON public.submissions TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.submissions;
CREATE POLICY sf9_insert ON public.submissions FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("status", "updatedAt") ON public.submissions TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.submissions;
CREATE POLICY sf9_update ON public.submissions FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("id", "submissionId", "mentorId", "rubricScores", "freeform", "strengths", "nextStep", "createdAt", "updatedAt") ON public.feedback TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.feedback;
CREATE POLICY sf9_select ON public.feedback FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "submissionId", "mentorId", "rubricScores", "freeform", "strengths", "nextStep", "updatedAt", "createdAt") ON public.feedback TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.feedback;
CREATE POLICY sf9_insert ON public.feedback FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "studentId", "weekOf", "sourceFeedbackIds", "items", "model", "version", "createdAt") ON public.weekly_plans TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.weekly_plans;
CREATE POLICY sf9_select ON public.weekly_plans FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "studentId", "weekOf", "sourceFeedbackIds", "items", "model", "version", "createdAt") ON public.weekly_plans TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.weekly_plans;
CREATE POLICY sf9_insert ON public.weekly_plans FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("items") ON public.weekly_plans TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.weekly_plans;
CREATE POLICY sf9_update ON public.weekly_plans FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("id", "studentId", "mentorId", "startedAt", "endedAt") ON public.mentor_assignments TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.mentor_assignments;
CREATE POLICY sf9_select ON public.mentor_assignments FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "studentId", "mentorId", "startedAt") ON public.mentor_assignments TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.mentor_assignments;
CREATE POLICY sf9_insert ON public.mentor_assignments FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("endedAt") ON public.mentor_assignments TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.mentor_assignments;
CREATE POLICY sf9_update ON public.mentor_assignments FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("id", "studentId", "fromMentorId", "toMentorId", "reasonCode", "note", "createdAt") ON public.mentor_switch_events TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.mentor_switch_events;
CREATE POLICY sf9_select ON public.mentor_switch_events FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "studentId", "fromMentorId", "toMentorId", "reasonCode", "note", "createdAt") ON public.mentor_switch_events TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.mentor_switch_events;
CREATE POLICY sf9_insert ON public.mentor_switch_events FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "mentorId", "orgId", "title", "description", "skill", "language", "status", "scheduledAt", "durationMinutes", "capacity", "joinUrl", "startedAt", "endedAt", "recordingMediaId", "recordingPublishedAt", "createdAt", "updatedAt") ON public.live_classes TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.live_classes;
CREATE POLICY sf9_select ON public.live_classes FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "mentorId", "orgId", "title", "description", "skill", "language", "status", "scheduledAt", "durationMinutes", "capacity", "joinUrl", "startedAt", "endedAt", "recordingMediaId", "recordingPublishedAt", "updatedAt", "createdAt") ON public.live_classes TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.live_classes;
CREATE POLICY sf9_insert ON public.live_classes FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("title", "description", "skill", "language", "status", "scheduledAt", "durationMinutes", "capacity", "joinUrl", "startedAt", "endedAt", "recordingMediaId", "recordingPublishedAt", "updatedAt") ON public.live_classes TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.live_classes;
CREATE POLICY sf9_update ON public.live_classes FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("id", "classId", "studentId", "registeredAt", "attendedAt", "watchedSeconds", "completedAt") ON public.live_class_registrations TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.live_class_registrations;
CREATE POLICY sf9_select ON public.live_class_registrations FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "classId", "studentId", "registeredAt", "watchedSeconds") ON public.live_class_registrations TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.live_class_registrations;
CREATE POLICY sf9_insert ON public.live_class_registrations FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("attendedAt", "watchedSeconds", "completedAt") ON public.live_class_registrations TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.live_class_registrations;
CREATE POLICY sf9_update ON public.live_class_registrations FOR UPDATE TO sf9 USING (true) WITH CHECK (true);
GRANT DELETE ON public.live_class_registrations TO sf9;
DROP POLICY IF EXISTS sf9_delete ON public.live_class_registrations;
CREATE POLICY sf9_delete ON public.live_class_registrations FOR DELETE TO sf9 USING (true);

GRANT SELECT ("id", "provider", "externalId", "kind", "status", "ownerUserId", "localPath", "playbackUrl", "sizeBytes", "durationSeconds", "retentionUntil", "deletedAt", "createdAt") ON public.media_assets TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.media_assets;
CREATE POLICY sf9_select ON public.media_assets FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "provider", "durationSeconds", "ownerUserId", "kind", "status", "retentionUntil", "createdAt") ON public.media_assets TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.media_assets;
CREATE POLICY sf9_insert ON public.media_assets FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("externalId", "status", "localPath", "playbackUrl", "sizeBytes", "durationSeconds", "retentionUntil", "deletedAt") ON public.media_assets TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.media_assets;
CREATE POLICY sf9_update ON public.media_assets FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("id", "userId", "policyVersion", "scope", "granted", "grantedAt", "revokedAt", "guardianName", "guardianEmail") ON public.consent_records TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.consent_records;
CREATE POLICY sf9_select ON public.consent_records FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "userId", "scope", "policyVersion", "granted", "guardianName", "guardianEmail", "grantedAt", "revokedAt") ON public.consent_records TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.consent_records;
CREATE POLICY sf9_insert ON public.consent_records FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "studentId", "wordId", "word", "heard", "matched", "engine", "createdAt") ON public.pronunciation_attempts TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.pronunciation_attempts;
CREATE POLICY sf9_select ON public.pronunciation_attempts FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "studentId", "wordId", "word", "heard", "matched", "engine", "createdAt") ON public.pronunciation_attempts TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.pronunciation_attempts;
CREATE POLICY sf9_insert ON public.pronunciation_attempts FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "studentId", "mode", "score", "total", "durationSeconds", "createdAt") ON public.battle_attempts TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.battle_attempts;
CREATE POLICY sf9_select ON public.battle_attempts FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "studentId", "mode", "score", "total", "durationSeconds", "createdAt") ON public.battle_attempts TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.battle_attempts;
CREATE POLICY sf9_insert ON public.battle_attempts FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("requestId", "id", "userId", "sender", "body", "createdAt") ON public.support_messages TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.support_messages;
CREATE POLICY sf9_select ON public.support_messages FOR SELECT TO sf9 USING (true);
GRANT INSERT ("requestId", "id", "userId", "sender", "body", "createdAt") ON public.support_messages TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.support_messages;
CREATE POLICY sf9_insert ON public.support_messages FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "studentId", "classId", "lessonId", "orgId", "policyVersion", "phaseSeconds", "anchorAt", "openedAt", "effectiveStartAt", "lastAcceptedAt", "effectiveEndAt", "finalizeAfter", "finalizedAt", "state", "createdAt", "updatedAt") ON public.learning_activity_sessions TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.learning_activity_sessions;
CREATE POLICY sf9_select ON public.learning_activity_sessions FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "studentId", "classId", "lessonId", "orgId", "policyVersion", "phaseSeconds", "anchorAt", "openedAt", "effectiveStartAt", "state", "updatedAt", "createdAt", "finalizeAfter") ON public.learning_activity_sessions TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.learning_activity_sessions;
CREATE POLICY sf9_insert ON public.learning_activity_sessions FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("lastAcceptedAt", "effectiveEndAt", "finalizeAfter", "finalizedAt", "state", "updatedAt") ON public.learning_activity_sessions TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.learning_activity_sessions;
CREATE POLICY sf9_update ON public.learning_activity_sessions FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("sessionId", "slotIndex", "signal", "evidence", "receivedAt") ON public.activity_checkpoints TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.activity_checkpoints;
CREATE POLICY sf9_select ON public.activity_checkpoints FOR SELECT TO sf9 USING (true);
GRANT INSERT ("sessionId", "slotIndex", "signal", "evidence", "receivedAt") ON public.activity_checkpoints TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.activity_checkpoints;
CREATE POLICY sf9_insert ON public.activity_checkpoints FOR INSERT TO sf9 WITH CHECK (true);

GRANT SELECT ("id", "sessionId", "expectedCount", "deliveredCount", "observedCount", "unconfirmedCount", "intervalSeconds", "policyVersion", "coverageReason", "finalizerVersion", "finalizedAt") ON public.attendance_summaries TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.attendance_summaries;
CREATE POLICY sf9_select ON public.attendance_summaries FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "sessionId", "expectedCount", "deliveredCount", "observedCount", "unconfirmedCount", "intervalSeconds", "policyVersion", "coverageReason", "finalizerVersion", "finalizedAt") ON public.attendance_summaries TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.attendance_summaries;
CREATE POLICY sf9_insert ON public.attendance_summaries FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("expectedCount", "deliveredCount", "observedCount", "unconfirmedCount", "intervalSeconds", "policyVersion", "coverageReason", "finalizerVersion", "finalizedAt") ON public.attendance_summaries TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.attendance_summaries;
CREATE POLICY sf9_update ON public.attendance_summaries FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("id", "registrationId", "classId", "studentId", "state", "evidenceSource", "reasonCode", "revision", "lastIdempotencyKey", "reviewerUserId", "decidedAt", "createdAt", "updatedAt") ON public.attendance_decisions TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.attendance_decisions;
CREATE POLICY sf9_select ON public.attendance_decisions FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "registrationId", "classId", "studentId", "state", "evidenceSource", "reasonCode", "revision", "lastIdempotencyKey", "reviewerUserId", "decidedAt", "updatedAt", "createdAt") ON public.attendance_decisions TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.attendance_decisions;
CREATE POLICY sf9_insert ON public.attendance_decisions FOR INSERT TO sf9 WITH CHECK (true);
GRANT UPDATE ("state", "evidenceSource", "reasonCode", "revision", "lastIdempotencyKey", "reviewerUserId", "decidedAt", "updatedAt") ON public.attendance_decisions TO sf9;
DROP POLICY IF EXISTS sf9_update ON public.attendance_decisions;
CREATE POLICY sf9_update ON public.attendance_decisions FOR UPDATE TO sf9 USING (true) WITH CHECK (true);

GRANT SELECT ("id", "decisionId", "registrationId", "previousState", "newState", "expectedRevision", "newRevision", "evidenceSource", "reasonCode", "actorUserId", "providerName", "idempotencyKey", "note", "createdAt") ON public.attendance_decision_audits TO sf9;
DROP POLICY IF EXISTS sf9_select ON public.attendance_decision_audits;
CREATE POLICY sf9_select ON public.attendance_decision_audits FOR SELECT TO sf9 USING (true);
GRANT INSERT ("id", "decisionId", "registrationId", "previousState", "newState", "expectedRevision", "newRevision", "evidenceSource", "reasonCode", "actorUserId", "providerName", "idempotencyKey", "note", "createdAt") ON public.attendance_decision_audits TO sf9;
DROP POLICY IF EXISTS sf9_insert ON public.attendance_decision_audits;
CREATE POLICY sf9_insert ON public.attendance_decision_audits FOR INSERT TO sf9 WITH CHECK (true);


-- Match the default seven-day purge window. A summary must survive cleanup.
GRANT DELETE ON public.activity_checkpoints TO sf9;
DROP POLICY IF EXISTS sf9_delete ON public.activity_checkpoints;
CREATE POLICY sf9_delete ON public.activity_checkpoints FOR DELETE TO sf9 USING (
  EXISTS (
    SELECT 1 FROM public.learning_activity_sessions s
    JOIN public.attendance_summaries a ON a."sessionId" = s.id
    WHERE s.id = activity_checkpoints."sessionId" AND s.state IN ('finalized','cancelled')
      AND s."finalizedAt" <= CURRENT_TIMESTAMP - interval '7 days'
  )
);
