import { publishedAssignment } from '../curriculum/visibility.js'
import { prisma, readObjectList, readRecord } from '@skillflex/db'
import { startOfWeekIST, type RubricCriterion } from '@skillflex/shared'

/**
 * A type alias, not an interface, on purpose: TypeScript only infers an implicit
 * index signature for aliases, and without one PlanItem[] is not assignable to
 * Prisma's InputJsonValue when writing the Json `items` column.
 */
export type PlanItem = {
  title: string
  /** Provenance shown in the UI: which mentor said this, and when. */
  why: string
  sourceFeedbackId: string
  done: boolean
}

/** Monday 00:00 of the week containing `d` — plans are keyed by week. */
function startOfWeek(d: Date): Date {
  // Delegated to shared so the seed and the API agree on the boundary, and so it
  // is India time rather than whatever timezone the host happens to be in.
  return startOfWeekIST(d)
}

type PlanTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

// Generation and checkbox edits must see each other's committed version,
// including when two tabs open a plan that doesn't exist yet.
export function withPlanLock<T>(studentId: string, work: (tx: PlanTx) => Promise<T>) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${studentId}, 8744))`
    return work(tx)
  }, { isolationLevel: 'ReadCommitted' })
}

/**
 * Build (or return) this week's plan for a student.
 *
 * This is the "AI" step, and in v1 it is deliberately a deterministic
 * restructurer rather than an LLM call: it takes the mentor's nextStep and
 * lowest rubric scores and turns them into an ordered checklist. No model is
 * invoked, so there is nothing that can hallucinate an assessment.
 *
 * Swapping in an LLM later means replacing composeItems() alone — the contract
 * (input: real Feedback rows, output: items each carrying a sourceFeedbackId)
 * stays the same, and that contract is what keeps AI in a derived-only role.
 */
export function buildWeeklyPlan(studentId: string) {
  return withPlanLock(studentId, tx => currentPlan(tx, studentId))
}

async function currentPlan(tx: PlanTx, studentId: string) {
  const weekOf = startOfWeek(new Date())

  const recentFeedback = await tx.feedback.findMany({
    where: { submission: { studentId, assignment: publishedAssignment } },
    include: { submission: { include: { assignment: true } }, mentor: { include: { user: { select: { name: true } } } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 5,
  })

  // No human feedback means no plan. This is a hard rule, not a fallback.
  if (recentFeedback.length === 0) return null

  const sourceIds = recentFeedback.map((f) => f.id)
  const existing = await tx.weeklyPlan.findFirst({
    where: { studentId, weekOf },
    orderBy: { version: 'desc' },
  })

  // Regenerate only if new feedback landed since the plan was built.
  if (existing) {
    const known = new Set(readObjectList<string>(existing.sourceFeedbackIds))
    const isStale = known.size !== sourceIds.length || sourceIds.some(id => !known.has(id))
    if (!isStale) return existing
  }

  // Within one week, dedupe and progress both identify tasks by normalized
  // title. Keep checks for retained tasks while updating their provenance.
  const completed = new Set(readObjectList<PlanItem>(existing?.items)
    .filter(item => item.done).map(item => taskKey(item.title)))
  const items = composeItems(recentFeedback).map(item => ({
    ...item, done: completed.has(taskKey(item.title)),
  }))
  return tx.weeklyPlan.create({
    data: {
      studentId,
      weekOf,
      version: (existing?.version ?? 0) + 1,
      sourceFeedbackIds: sourceIds,
      items,
      model: 'rule-based-v1',
    },
  })
}

export function taskKey(title: string) {
  return title.trim().toLowerCase()
}

interface FeedbackWithContext {
  id: string
  createdAt: Date
  freeform: string
  nextStep: string | null
  strengths: string | null
  rubricScores: unknown
  mentor: { user: { name: string } }
  submission: { assignment: { title: string; rubric: unknown } }
}

/**
 * Turn mentor feedback into an ordered checklist.
 * Priority: explicit nextStep first (the mentor said it outright), then the
 * weakest rubric criteria (the mentor said it in numbers).
 */
function composeItems(feedback: FeedbackWithContext[]): PlanItem[] {
  const items: PlanItem[] = []

  for (const f of feedback) {
    const mentorName = f.mentor.user.name
    const assignment = f.submission.assignment.title

    if (f.nextStep && f.nextStep.trim().length > 0) {
      items.push({
        title: f.nextStep.trim(),
        why: `${mentorName} set this as your next step on "${assignment}"`,
        sourceFeedbackId: f.id,
        done: false,
      })
    }

    const rubric = readObjectList<RubricCriterion>(f.submission.assignment.rubric)
    const scores = readRecord(f.rubricScores)

    const weakest = rubric
      .map((c) => {
        const raw = scores[c.key]
        const score = typeof raw === 'number' ? raw : null
        return score === null ? null : { criterion: c, ratio: score / c.max, score }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .filter((x) => x.ratio < 0.7)
      .sort((a, b) => a.ratio - b.ratio)
      .slice(0, 2)

    for (const w of weakest) {
      items.push({
        title: `Practise ${w.criterion.label.toLowerCase()} — record one 60-second take this week`,
        why: `${mentorName} scored you ${w.score}/${w.criterion.max} on ${w.criterion.label} in "${assignment}"`,
        sourceFeedbackId: f.id,
        done: false,
      })
    }
  }

  // Cap it. A 14-item plan is a plan nobody does.
  return dedupe(items).slice(0, 5)
}

function dedupe(items: PlanItem[]): PlanItem[] {
  const seen = new Set<string>()
  return items.filter((i) => {
    const key = taskKey(i.title)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export async function visiblePlanSources(studentId: string, ids?: string[], db: PlanTx = prisma) {
  const rows = await db.feedback.findMany({
    where: { ...(ids ? { id: { in: ids } } : {}), submission: { studentId, assignment: publishedAssignment } },
    select: { id: true },
  })
  return new Set(rows.map(row => row.id))
}
