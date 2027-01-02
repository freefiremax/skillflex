import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bestEvaluations } from '../apps/api/src/modules/submissions/scoring.ts'

test('uses the highest whole human evaluation per student and assignment', () => {
  const evaluation = (attempt, rubricScores, status = 'reviewed') => ({
    rubricScores, submission: { studentId: 'student', assignmentId: 'assignment', attempt, status,
      assignment: { rubric: [{ key: 'voice', max: 5 }, { key: 'structure', max: 10 }] } },
  })
  const original = evaluation(1, { voice: 5, structure: 6 })
  const lower = evaluation(2, { voice: 2, structure: 10 })
  assert.deepEqual(bestEvaluations([lower, original]), [{ evaluation: original, percent: 80 }])
  assert.deepEqual(bestEvaluations([lower]), [{ evaluation: lower, percent: 70 }])
  assert.equal(bestEvaluations([evaluation(2, { voice: 5, structure: 10 }, 'submitted'), original])[0].percent, 80)
})
