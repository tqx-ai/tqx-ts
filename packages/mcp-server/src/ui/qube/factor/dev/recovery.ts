import { FACTOR_REPORT_META } from '../../../../research/factor-report/contract'
import type { FactorReport } from '../../../../research/factor-report/contract'

export const recoveryCases = {
  complete: ['Complete history', 'Display the full snapshot without a recovery query.'],
  summary: [
    'Missing private data',
    'Show saved metrics, then reload the original factor group chart.',
  ],
  'text-summary': [
    'Text-only summary',
    'Validate the JSON text summary and original analysis ID before recovery.',
  ],
  'input-only': [
    'Input-only history',
    'Recover from the original input without starting a new analysis.',
  ],
  'slow-initialize': [
    'Slow host initialization',
    'Initialize after 1.5 seconds, replay only input, then recover without stale errors.',
  ],
  loading: [
    'Slow recovery',
    'Keep saved metrics and Loading visible for 3 seconds; Retry stays disabled.',
  ],
  incompatible: [
    'Incompatible saved format',
    'Use the valid summary to recover data from an incompatible private payload.',
  ],
  auth: [
    'Expired authorization',
    'Keep saved metrics and request reconnection, then allow manual Retry.',
  ],
  'missing-run': [
    'Missing or inaccessible analysis',
    'Keep saved metrics and explain that the analysis cannot be accessed.',
  ],
  timeout: [
    'Connection timeout',
    'Drop query replies; show a timeout after 20 seconds and allow Retry.',
  ],
  retry: [
    'First failure, then success',
    'Fail the first recovery attempt; click Retry in the card to succeed.',
  ],
  limited: [
    'Host without tool access',
    'Show saved metrics and offer Open in browser when the report cannot be reloaded.',
  ],
  unidentified: [
    'Missing analysis identity',
    'Never guess the analysis ID; ask to reopen the original report.',
  ],
  mismatch: [
    'Conflicting analysis identities',
    'Stop recovery when the public summary and private payload identify different analyses.',
  ],
} as const

export type FactorRecoveryCase = keyof typeof recoveryCases

export function replayResult(
  report: FactorReport,
  recovery: FactorRecoveryCase,
): Record<string, unknown> {
  const result: Record<string, unknown> = {
    content: [{ type: 'text', text: JSON.stringify(report.summary) }],
    structuredContent: report.summary,
  }
  if (recovery === 'complete') result['_meta'] = { [FACTOR_REPORT_META]: report }
  if (recovery === 'text-summary') delete result.structuredContent
  if (recovery === 'incompatible')
    result['_meta'] = { [FACTOR_REPORT_META]: { ...report, chart: 'legacy' } }
  if (recovery === 'unidentified') return { content: [] }
  if (recovery === 'mismatch')
    result['_meta'] = {
      [FACTOR_REPORT_META]: { ...report, analysisId: 'aaaaaaaaaaaaaaaaaaaaaaaa' },
    }
  return result
}

export function recoveryError(recovery: FactorRecoveryCase, attempt: number): string | undefined {
  if (recovery === 'auth') return 'AUTHORIZATION_REQUIRED'
  if (recovery === 'missing-run') return 'NOT_FOUND'
  if (recovery === 'retry' && attempt === 1) return 'REPORT_UNAVAILABLE'
  return undefined
}
