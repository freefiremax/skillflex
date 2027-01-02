const clientErrors: Record<number, [string, string]> = {
  400: ['BAD_REQUEST', 'Check your request and try again.'],
  401: ['UNAUTHENTICATED', 'Please sign in again.'],
  403: ['FORBIDDEN', 'You do not have access.'],
  404: ['NOT_FOUND', 'This item could not be found.'],
  409: ['CONFLICT', 'The request conflicts with existing data.'],
  413: ['REQUEST_TOO_LARGE', 'This upload is too large.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'This format is unsupported.'],
  429: ['RATE_LIMITED', 'Too many requests. Try again later.'],
}

export function safeFrameworkError(value: number) {
  if (value >= 400 && value < 500 && Number.isInteger(value)) {
    const [code, message] = clientErrors[value] ?? clientErrors[400]!
    return { status: value, code, message }
  }
  return { status: 500, code: 'INTERNAL', message: 'Something broke on our side' }
}
