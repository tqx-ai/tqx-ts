import { REPORT_META } from '../../../../research/backtest-report/contract'
import type { Report } from '../../../../research/backtest-report/contract'

export const recoveryCases = {
  complete: ['Complete history', 'Display the full snapshot without a recovery query.'],
  summary: ['Missing private data', 'Show saved metrics, then reload the original backtest chart.'],
  'text-summary': [
    'Text-only summary',
    'Validate the JSON text summary and original run ID before recovery.',
  ],
  'input-only': [
    'Input-only history',
    'Recover from the original input without starting a new backtest.',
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
    'Missing or inaccessible run',
    'Keep saved metrics and explain that the backtest cannot be accessed.',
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
    'Missing run identity',
    'Never guess the run ID; ask to reopen the original report.',
  ],
  mismatch: [
    'Conflicting run identities',
    'Stop recovery when the public summary and private payload identify different runs.',
  ],
} as const
export type RecoveryCase = keyof typeof recoveryCases
export function replayResult(report: Report, recovery: RecoveryCase): Record<string, unknown> {
  const result: Record<string, unknown> = {
    content: [{ type: 'text', text: JSON.stringify(report.summary) }],
    structuredContent: report.summary,
  }
  if (recovery === 'complete') result['_meta'] = { [REPORT_META]: report }
  if (recovery === 'text-summary') delete result.structuredContent
  if (recovery === 'incompatible')
    result['_meta'] = { [REPORT_META]: { ...report, chart: 'legacy' } }
  if (recovery === 'unidentified') return { content: [] }
  if (recovery === 'mismatch')
    result['_meta'] = { [REPORT_META]: { ...report, runId: 'aaaaaaaaaaaaaaaaaaaaaaaa' } }
  return result
}
export function recoveryError(recovery: RecoveryCase, attempt: number): string | undefined {
  if (recovery === 'auth') return 'AUTHORIZATION_REQUIRED'
  if (recovery === 'missing-run') return 'NOT_FOUND'
  if (recovery === 'retry' && attempt === 1) return 'REPORT_UNAVAILABLE'
  return undefined
}
