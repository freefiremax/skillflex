// Students can start work only when both the assignment and its track are published.
export const publishedAssignment = {
  isPublished: true,
  lesson: { module: { track: { isPublished: true } } },
} as const
