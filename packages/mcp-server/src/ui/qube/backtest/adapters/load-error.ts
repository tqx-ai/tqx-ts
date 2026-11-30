import * as v from 'valibot'
import { readStructuredContent } from './tool-content'

export class ReportLoadError extends Error {
  constructor(readonly code: string) {
    super(code === 'IDENTITY_MISMATCH' ? 'Report identity mismatch' : code)
  }
}

export function toolLoadError(result: Record<string, unknown>) {
  const payload = v.safeParse(
    v.object({
      error: v.object({
        code: v.string(),
        details: v.optional(v.unknown()),
      }),
    }),
    readStructuredContent(result),
  )
  // Optional diagnostics must not invalidate an otherwise valid public error code.
  const details = v.safeParse(
    v.nullish(v.object({ status: v.optional(v.number()) })),
    payload.success ? payload.output.error.details : undefined,
  )
  const status = details.success ? details.output?.status : undefined
  const code =
    status === 401 || status === 403
      ? 'AUTHORIZATION_REQUIRED'
      : status === 404
        ? 'NOT_FOUND'
        : payload.success
          ? payload.output.error.code
          : 'REPORT_UNAVAILABLE'
  return new ReportLoadError(code)
}

export function loadErrorMessage(error: unknown): string {
  const code = error instanceof ReportLoadError ? error.code : ''
  if (
    ['AUTHORIZATION_REQUIRED', 'UNAUTHORIZED', 'FORBIDDEN', 'HTTP_401', 'HTTP_403'].includes(code)
  )
    return 'Reconnect TQX in your host to restore access, then retry loading this report.'
  if (['NOT_FOUND', 'RUN_NOT_FOUND', 'RESOURCE_NOT_FOUND', 'HTTP_404'].includes(code))
    return 'This backtest is no longer available or you do not have access to it.'
  if (code === 'IDENTITY_MISMATCH')
    return 'Report identity mismatch. Reopen the original backtest report from the conversation.'
  if (error instanceof Error && /timed out|timeout/i.test(error.message))
    return 'Loading timed out. Retry loading this report when the connection is available.'
  if (error instanceof v.ValiError)
    return 'The report format is incompatible. Retry loading the current report data.'
  return 'Unable to load this report. Check the connection and retry.'
}
