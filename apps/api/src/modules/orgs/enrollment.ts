// A cohort is optional. Only an unambiguous student membership grants scope.
export function enrolledStudent(orgId: string) {
  return {
    role: 'student',
    memberships: {
      some: { orgId, role: 'student' },
      none: { orgId: { not: orgId }, role: 'student' },
    },
  }
}
