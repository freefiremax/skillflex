import { readObjectList, readRecord } from '@skillflex/db'

export function rubricPercent(rubric: unknown, values: unknown) {
  const criteria = readObjectList<{ key: string; max: number }>(rubric).filter(c => c?.max > 0)
  if (!criteria.length) return null
  const scores = readRecord(values)
  return criteria.reduce((sum, c) => {
    const score = scores[c.key]
    return sum + (typeof score === 'number' ? Math.max(0, Math.min(1, score / c.max)) : 0)
  }, 0) * 100 / criteria.length
}

type Evaluation = {
  rubricScores: unknown
  submission: { studentId: string; assignmentId: string; attempt: number; status: string; assignment: { rubric: unknown } }
}

export function bestEvaluations<T extends Evaluation>(feedback: T[]) {
  const best = new Map<string, { evaluation: T; percent: number }>()
  for (const evaluation of feedback) {
    const { submission } = evaluation
    if (submission.status !== 'reviewed') continue
    const percent = rubricPercent(submission.assignment.rubric, evaluation.rubricScores)
    if (percent === null) continue
    const key = JSON.stringify([submission.studentId, submission.assignmentId])
    const current = best.get(key)
    if (!current || current.percent < percent ||
      (current.percent === percent && current.evaluation.submission.attempt > submission.attempt)) {
      best.set(key, { evaluation, percent })
    }
  }
  return [...best.values()]
}
