/**
 * Seed a demo tenant end to end so the stack is explorable the moment it boots:
 * one college, a cohort, three mentors (different languages + skills), a few
 * students already auto-assigned, a two-track curriculum with assignments, and
 * a couple of submissions with real mentor feedback + a derived weekly plan.
 *
 * The operator supplies an ephemeral password for a disposable socket-only database.
 */
import { Client } from 'pg'
import bcrypt from 'bcryptjs'
import { PrismaClient } from '@prisma/client'
import { STANDARD_SEAT_PRICE, startOfWeekIST } from '@skillflex/shared'

const prisma = new PrismaClient()


async function main() {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL || process.env.CLOUDFLARE) {
    throw new Error('Demo seed is disabled in production')
  }
  const password = process.env.SKILLFLEX_LOCAL_SEED_PASSWORD
  const url = new URL(process.env.DATABASE_URL ?? 'about:blank')
  const socket = url.searchParams.get('host') ?? ''
  if (!password || password.length < 20 || url.protocol !== 'postgresql:' ||
      url.hostname !== 'localhost' || url.pathname !== '/skillflex_demo_disposable' ||
      url.username !== 'postgres' || !/^\/tmp\/sf-demo\.[a-zA-Z0-9]+$/.test(socket) ||
      [...url.searchParams].length !== 1 || !/^[0-9]+$/.test(url.port)) {
    throw new Error('Seed requires an isolated disposable local PostgreSQL socket and ephemeral password')
  }
  const probe = new Client({ host: socket, port: Number(url.port), user: 'postgres',
    database: 'skillflex_demo_disposable', ssl: false })
  await probe.connect()
  try {
    const { rows } = await probe.query("SELECT inet_server_addr() IS NULL AND current_setting('listen_addresses')='' AS isolated")
    if (!rows[0]?.isolated) throw new Error('Seed requires socket-only PostgreSQL')
  } finally { await probe.end() }
  console.log('Seeding SkillFlex demo data...')
  const passwordHash = await bcrypt.hash(password, 10)

  // --- Clean slate (dev only) --------------------------------------------
  await prisma.$transaction([
    prisma.liveClassRegistration.deleteMany(),
    prisma.liveClass.deleteMany(),
    prisma.battleAttempt.deleteMany(),
    prisma.pronunciationAttempt.deleteMany(),
    prisma.weeklyPlan.deleteMany(),
    prisma.feedback.deleteMany(),
    prisma.submission.deleteMany(),
    prisma.mentorSwitchEvent.deleteMany(),
    prisma.mentorAssignment.deleteMany(),
    prisma.assignment.deleteMany(),
    prisma.lessonAsset.deleteMany(),
    prisma.lesson.deleteMany(),
    prisma.module.deleteMany(),
    prisma.track.deleteMany(),
    prisma.mediaAsset.deleteMany(),
    prisma.consentRecord.deleteMany(),
    prisma.studentProfile.deleteMany(),
    prisma.mentorProfile.deleteMany(),
    prisma.orgMembership.deleteMany(),
    prisma.cohort.deleteMany(),
    prisma.subscription.deleteMany(),
    prisma.organization.deleteMany(),
    prisma.user.deleteMany(),
  ])

  // --- College + cohort + subscription -----------------------------------
  const org = await prisma.organization.create({
    data: { name: 'Amrutvahini College of Engineering', slug: 'avcoe', state: 'Maharashtra', city: 'Sangamner' },
  })
  const cohort = await prisma.cohort.create({
    data: { orgId: org.id, name: 'TE Computer 2026', year: 2026 },
  })
  await prisma.subscription.create({
    data: { orgId: org.id, seats: 120, status: 'active', pricePerSeat: STANDARD_SEAT_PRICE.amountPaise },
  })

  // --- Platform + college admin ------------------------------------------
  await prisma.user.create({
    data: { name: 'Platform Admin', email: 'admin@skillflex.in', passwordHash, role: 'platform_admin' },
  })
  const collegeAdmin = await prisma.user.create({
    data: { name: 'Prof. Deshmukh', email: 'tpo@avcoe.in', passwordHash, role: 'college_admin' },
  })
  await prisma.orgMembership.create({
    data: { orgId: org.id, userId: collegeAdmin.id, role: 'college_admin' },
  })

  // --- Mentors (cross-institutional pool, NO org membership) -------------
  const mentorData = [
    {
      name: 'Anjali Rao',
      email: 'anjali@skillflex.in',
      headline: 'Interview coach, ex-TCS',
      bio: 'Ten years taking freshers from campus to first offer. I go slow on fundamentals.',
      languages: ['en', 'hi'],
      skills: ['interview_answering', 'self_introduction', 'body_language'],
    },
    {
      name: 'Sagar Patil',
      email: 'sagar@skillflex.in',
      headline: 'GD & presentation specialist (Marathi/Hindi)',
      bio: 'Marathi-first mentor. I fix the fear of speaking before we touch technique.',
      languages: ['mr', 'hi', 'en'],
      skills: ['group_discussion', 'presentation', 'teamwork'],
    },
    {
      name: 'Neha Verma',
      email: 'neha@skillflex.in',
      headline: 'Written & email communication',
      bio: 'Corporate comms trainer. Emails, conflict conversations, the awkward stuff.',
      languages: ['en', 'hi'],
      skills: ['email_writing', 'conflict_handling', 'self_introduction'],
    },
  ]

  const mentors = []
  for (const m of mentorData) {
    const user = await prisma.user.create({
      data: { name: m.name, email: m.email, passwordHash, role: 'mentor' },
    })
    const profile = await prisma.mentorProfile.create({
      data: {
        userId: user.id,
        isVerified: true,
        headline: m.headline,
        bio: m.bio,
        languages: m.languages,
        skills: m.skills,
        maxActiveStudents: 25,
      },
    })
    mentors.push(profile)
  }

  // --- Students (auto-assigned to a mentor by language overlap) ----------
  const studentData = [
    { name: 'Rahul Jadhav', email: 'rahul@student.avcoe.in', languages: ['mr', 'hi'] },
    { name: 'Priya Kulkarni', email: 'priya@student.avcoe.in', languages: ['en', 'hi'] },
    { name: 'Aditya Shinde', email: 'aditya@student.avcoe.in', languages: ['hi', 'en'] },
  ]

  const students = []
  for (const s of studentData) {
    const user = await prisma.user.create({
      data: { name: s.name, email: s.email, passwordHash, role: 'student' },
    })
    await prisma.orgMembership.create({
      data: { orgId: org.id, userId: user.id, role: 'student' },
    })
    const profile = await prisma.studentProfile.create({
      data: { userId: user.id, cohortId: cohort.id, preferredLanguages: s.languages, branch: 'Computer' },
    })
    await prisma.consentRecord.create({
      data: { userId: user.id, policyVersion: '2026-08-v1', scope: 'video_recording', granted: true },
    })

    // Language-overlap assignment (mirrors assignInitialMentor's logic).
    const best = [...mentors]
      .map((m) => {
        const mentorLangs = m.languages as unknown as string[]
        const overlap = (s.languages as string[]).filter((l) => mentorLangs.includes(l)).length
        return { m, overlap }
      })
      .sort((a, b) => b.overlap - a.overlap)[0]!.m

    await prisma.mentorAssignment.create({ data: { studentId: profile.id, mentorId: best.id } })
    await prisma.mentorSwitchEvent.create({
      data: { studentId: profile.id, toMentorId: best.id, reasonCode: 'initial_assignment' },
    })
    students.push({ profile, mentorId: best.id })
  }

  // --- Curriculum --------------------------------------------------------
  const rubricSelfIntro = [
    { key: 'clarity', label: 'Clarity', max: 5 },
    { key: 'structure', label: 'Structure', max: 5 },
    { key: 'confidence', label: 'Confidence', max: 5 },
  ]
  const rubricGD = [
    { key: 'contribution', label: 'Contribution', max: 5 },
    { key: 'listening', label: 'Active Listening', max: 5 },
    { key: 'clarity', label: 'Clarity', max: 5 },
  ]

  const track = await prisma.track.create({
    data: {
      slug: 'placement-readiness',
      title: 'Placement Readiness',
      description: 'The campus-to-offer soft-skills track.',
      order: 0,
      isPublished: true,
    },
  })

  const moduleIntro = await prisma.module.create({
    data: { trackId: track.id, title: 'Introducing Yourself', order: 0, summary: 'Tell me about yourself, done right.' },
  })
  const lessonIntro = await prisma.lesson.create({
    data: { moduleId: moduleIntro.id, title: 'The 60-second self-introduction', order: 0, durationSeconds: 300 },
  })
  // Multilingual: one asset row per language (no real media in dev).
  for (const language of ['en', 'hi', 'mr']) {
    await prisma.lessonAsset.create({ data: { lessonId: lessonIntro.id, language } })
  }
  const assignmentIntro = await prisma.assignment.create({
    data: {
      lessonId: lessonIntro.id,
      title: 'Record your self-introduction',
      brief: 'Record a 60-second introduction as if the interviewer just said "tell me about yourself".',
      rubric: rubricSelfIntro,
      maxDurationSeconds: 90,
    },
  })

  const moduleGD = await prisma.module.create({
    data: { trackId: track.id, title: 'Group Discussions', order: 1, summary: 'Being heard without talking over people.' },
  })
  const lessonGD = await prisma.lesson.create({
    data: { moduleId: moduleGD.id, title: 'Entering a GD confidently', order: 0, durationSeconds: 360 },
  })
  for (const language of ['en', 'hi', 'mr']) {
    await prisma.lessonAsset.create({ data: { lessonId: lessonGD.id, language } })
  }
  await prisma.assignment.create({
    data: {
      lessonId: lessonGD.id,
      title: 'Make your GD opening',
      brief: 'Record a 45-second opening statement for a GD on "Is remote work here to stay?"',
      rubric: rubricGD,
      maxDurationSeconds: 60,
    },
  })

  // --- A reviewed submission + feedback + weekly plan (Rahul) -------------
  const rahul = students[0]!
  // No playbackUrl: the seed has no real bytes to point at. It used to seed
  // '/media/submissions/demo-selfintro.webm', which no repo file ever provided — so
  // it 404'd in local dev, and on Vercel it was worse than a 404: the SPA fallback
  // answers /media/* with index.html, so the element got handed HTML and rendered as
  // a permanently blank player. Null is honest; the UI has a real empty state for it.
  const media = await prisma.mediaAsset.create({
    data: {
      provider: 'local',
      kind: 'submission_video',
      status: 'ready',
      ownerUserId: (await prisma.studentProfile.findUniqueOrThrow({ where: { id: rahul.profile.id } })).userId,
      playbackUrl: null,
      retentionUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
  })
  const submission = await prisma.submission.create({
    data: {
      assignmentId: assignmentIntro.id,
      studentId: rahul.profile.id,
      mediaId: media.id,
      status: 'reviewed',
      submittedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      note: 'Pehli baar record kiya, thoda nervous tha.',
    },
  })
  const feedback = await prisma.feedback.create({
    data: {
      submissionId: submission.id,
      mentorId: rahul.mentorId,
      rubricScores: { clarity: 4, structure: 2, confidence: 3 },
      freeform:
        'Good energy and your Marathi came through naturally. The problem is order — you jumped from hobbies to academics to projects and back. Pick one line each: who you are, what you build, what you want next.',
      strengths: 'Warm, genuine tone. You looked at the camera.',
      nextStep: 'Rerecord using a fixed 3-part structure: 1 line intro, 1 line strength, 1 line goal.',
    },
  })
  await prisma.weeklyPlan.create({
    data: {
      studentId: rahul.profile.id,
      weekOf: startOfWeekIST(new Date()),
      sourceFeedbackIds: [feedback.id],
      model: 'rule-based-v1',
      items: [
        {
          title: 'Rerecord using a fixed 3-part structure: 1 line intro, 1 line strength, 1 line goal.',
          why: 'Anjali Rao set this as your next step on "Record your self-introduction"',
          sourceFeedbackId: feedback.id,
          done: false,
        },
        {
          title: 'Practise structure — record one 60-second take this week',
          why: 'Anjali Rao scored you 2/5 on Structure in "Record your self-introduction"',
          sourceFeedbackId: feedback.id,
          done: false,
        },
      ],
    },
  })

  // --- Pronunciation practice history (Rahul) ------------------------------
  // Enough attempts, dated across the last few days, for the summary line on
  // /practice to have a streak and a "words cleared" count on first load.
  // Deliberately a mix: a drill nobody ever fails is not a drill.
  const DAY = 24 * 60 * 60 * 1000
  await prisma.pronunciationAttempt.createMany({
    data: [
      { studentId: rahul.profile.id, wordId: 'three', word: 'three', heard: 'tree', matched: false, createdAt: new Date(Date.now() - 2 * DAY) },
      { studentId: rahul.profile.id, wordId: 'three', word: 'three', heard: 'three', matched: true, createdAt: new Date(Date.now() - 2 * DAY + 60_000) },
      { studentId: rahul.profile.id, wordId: 'vegetable', word: 'vegetable', heard: 'veggie table', matched: false, createdAt: new Date(Date.now() - 1 * DAY) },
      { studentId: rahul.profile.id, wordId: 'vegetable', word: 'vegetable', heard: 'vegetable', matched: true, createdAt: new Date(Date.now() - 1 * DAY + 90_000) },
      { studentId: rahul.profile.id, wordId: 'film', word: 'film', heard: 'film', matched: true, createdAt: new Date(Date.now() - 1 * DAY + 150_000) },
      { studentId: rahul.profile.id, wordId: 'strengths', word: 'strengths', heard: 'strength', matched: false, createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000) },
      { studentId: rahul.profile.id, wordId: 'schedule', word: 'schedule', heard: 'schedule', matched: true, createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
    ],
  })

  // --- Battle attempt history (Rahul, Priya, Aditya) ------------------------
  // Objective facts only: score/total against a fixed answer key. Adjacent to
  // /practice history so the effort half of the level + the leaderboard have
  // real variation on first load. Kept deliberately imperfect — a "won"
  // battle means score === total, so Aditya (the quiet one) lands lower.
  const BATTLE_STUDENTS = [
    { student: rahul, data: [
      { mode: 'spelling', score: 8, total: 8, durationSeconds: 64 },
      { mode: 'sentence', score: 7, total: 10, durationSeconds: 91 },
      { mode: 'quiz', score: 9, total: 10, durationSeconds: 57 },
      { mode: 'spelling', score: 7, total: 8, durationSeconds: 71 },
    ]},
    { student: students[1]!, data: [
      { mode: 'spelling', score: 9, total: 10, durationSeconds: 82 },
      { mode: 'quiz', score: 10, total: 10, durationSeconds: 49 },
      { mode: 'sentence', score: 9, total: 10, durationSeconds: 73 },
      { mode: 'spelling', score: 8, total: 8, durationSeconds: 66 },
      { mode: 'quiz', score: 8, total: 10, durationSeconds: 60 },
    ]},
    { student: students[2]!, data: [
      { mode: 'spelling', score: 4, total: 8, durationSeconds: 88 },
      { mode: 'sentence', score: 5, total: 10, durationSeconds: 104 },
    ]},
  ] as const
  for (const { student, data } of BATTLE_STUDENTS) {
    await prisma.battleAttempt.createMany({
      data: data.map((d, i) => ({
        studentId: student.profile.id,
        mode: d.mode,
        score: d.score,
        total: d.total,
        durationSeconds: d.durationSeconds,
        // Backdate so the histories interleave with /practice, newest last.
        createdAt: new Date(Date.now() - (data.length - i) * 5 * 60 * 60 * 1000),
      })),
    })
  }

  // --- Live lectures + one published recording ----------------------------
  // Four classes on purpose, because each one exercises a different branch of
  // the join/visibility logic: an ended class with a recording, a class that is
  // live *right now* (so the pet and the Learn card have something to shout
  // about the moment you sign in), an open upcoming one, and one restricted to
  // this college so the org filter is visibly doing something.
  const MINUTE = 60_000
  const anjali = mentors[0]!
  const sagar = mentors[1]!
  const neha = mentors[2]!
  const priya = students[1]!
  const aditya = students[2]!

  const recordingMedia = await prisma.mediaAsset.create({
    data: {
      provider: 'local',
      kind: 'lecture_recording',
      status: 'ready',
      ownerUserId: anjali.userId,
      // Same honesty as the submission above: no bytes in the repo, so no URL.
      // The player renders its "recording unavailable" state instead of a
      // permanently blank <video>.
      playbackUrl: null,
      durationSeconds: 40 * 60,
    },
  })

  const endedClass = await prisma.liveClass.create({
    data: {
      mentorId: anjali.id,
      title: 'Cracking "Tell me about yourself"',
      description:
        'The 3-part structure, then eight live rewrites from whoever puts their intro in the chat.',
      skill: 'self_introduction',
      language: 'en',
      status: 'ended',
      scheduledAt: new Date(Date.now() - 6 * 24 * 60 * MINUTE),
      durationMinutes: 45,
      capacity: 100,
      startedAt: new Date(Date.now() - 6 * 24 * 60 * MINUTE),
      endedAt: new Date(Date.now() - (6 * 24 * 60 - 42) * MINUTE),
      recordingMediaId: recordingMedia.id,
      recordingPublishedAt: new Date(Date.now() - 5 * 24 * 60 * MINUTE),
    },
  })

  const liveNow = await prisma.liveClass.create({
    data: {
      mentorId: sagar.id,
      title: 'GD मध्ये कसं शिरायचं — without interrupting',
      description: 'Marathi-first. How to take the floor in a group discussion without talking over anyone.',
      skill: 'group_discussion',
      language: 'mr',
      status: 'live',
      scheduledAt: new Date(Date.now() - 15 * MINUTE),
      durationMinutes: 60,
      capacity: 80,
      joinUrl: 'https://meet.example.com/skillflex-gd-demo',
      startedAt: new Date(Date.now() - 12 * MINUTE),
    },
  })

  const upcomingOpen = await prisma.liveClass.create({
    data: {
      mentorId: neha.id,
      title: 'The email that actually gets a reply',
      description: 'Subject lines, the ask-in-the-first-line rule, and how to follow up without nagging.',
      skill: 'email_writing',
      language: 'en',
      status: 'scheduled',
      scheduledAt: new Date(Date.now() + 2 * 24 * 60 * MINUTE),
      durationMinutes: 45,
      capacity: 150,
      joinUrl: 'https://meet.example.com/skillflex-email-demo',
    },
  })

  const upcomingCollegeOnly = await prisma.liveClass.create({
    data: {
      mentorId: anjali.id,
      // orgId set == only AVCOE students see this one.
      orgId: org.id,
      title: 'Mock interview clinic — AVCOE TE Computer',
      description: 'Bring one question you got destroyed by. We do it again, on camera, in front of everyone.',
      skill: 'interview_answering',
      language: 'hi',
      status: 'scheduled',
      scheduledAt: new Date(Date.now() + 5 * 24 * 60 * MINUTE),
      durationMinutes: 90,
      capacity: 30,
    },
  })

  await prisma.liveClassRegistration.createMany({
    data: [
      // The ended class: two showed up, one didn't. Rahul finished the
      // recording, Priya is a third of the way in, Aditya missed it entirely
      // and has not opened the recording either — the exact shape the TPO's
      // attendance meter is there to surface.
      {
        classId: endedClass.id,
        studentId: rahul.profile.id,
        attendedAt: new Date(Date.now() - 6 * 24 * 60 * MINUTE),
        watchedSeconds: 40 * 60,
        completedAt: new Date(Date.now() - 4 * 24 * 60 * MINUTE),
      },
      {
        classId: endedClass.id,
        studentId: priya.profile.id,
        attendedAt: new Date(Date.now() - (6 * 24 * 60 - 3) * MINUTE),
        watchedSeconds: 14 * 60,
      },
      { classId: endedClass.id, studentId: aditya.profile.id },

      // Live now: registered but not yet in the room, so Join is a live action
      // rather than something already used up.
      { classId: liveNow.id, studentId: rahul.profile.id },
      { classId: liveNow.id, studentId: priya.profile.id },

      { classId: upcomingOpen.id, studentId: priya.profile.id },
      { classId: upcomingOpen.id, studentId: aditya.profile.id },

      { classId: upcomingCollegeOnly.id, studentId: rahul.profile.id },
    ],
  })

  console.log(`
Seed complete.

  College:        Amrutvahini College of Engineering  (slug: avcoe)
  Use your configured ephemeral local password.

  Platform admin  admin@skillflex.in
  College admin   tpo@avcoe.in
  Mentors         anjali@skillflex.in / sagar@... / neha@...
  Students        rahul@student.avcoe.in  (has feedback + a weekly plan)
                  priya@student.avcoe.in / aditya@student.avcoe.in

  Live lectures   1 ended (recording published) · 1 live right now · 2 upcoming
                  Rahul is registered for the live one — sign in as him to join.
`)
}

main()
  .catch(() => {
    console.error('Local fixture setup failed')
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
