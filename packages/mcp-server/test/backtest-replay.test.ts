import { describe, expect, it } from 'vitest'
import { REPORT_META } from '../src/research/backtest-report/contract'
import { readReplay } from '../src/ui/qube/backtest/adapters/replay'
import { loadErrorMessage, toolLoadError } from '../src/ui/qube/backtest/adapters/load-error'
import { fixture } from '../src/ui/qube/backtest/dev/fixtures'
import { recoveryCases, recoveryError, replayResult } from '../src/ui/qube/backtest/dev/recovery'

const report = fixture('hk-loss')
describe('bounded history replay', () => {
  it('validates structured summaries and compatibility text while rejecting oversized or untrusted identities', () => {
    const expected = {
      identity: { type: 'qube', runId: report.runId },
      summary: report.summary,
      reason: 'missing',
    }
    expect(readReplay({ structuredContent: report.summary })).toEqual(expected)
    expect(
      readReplay({ content: [{ type: 'text', text: JSON.stringify(report.summary) }] }),
    ).toEqual(expected)
    expect(
      readReplay({
        content: [{ type: 'text', text: ' '.repeat(16_385) + JSON.stringify(report.summary) }],
      }).identity,
    ).toBeUndefined()
    expect(
      readReplay({ structuredContent: { type: 'qube', runId: 'invalid' } }).identity,
    ).toBeUndefined()
    expect(readReplay({ _meta: { [REPORT_META]: report } }).identity).toBeUndefined()
    expect(readReplay({ structuredContent: { ...report.summary, metrics: null } })).toMatchObject({
      identity: expected.identity,
      summary: undefined,
    })
  })
  it.each([undefined, null])(
    'reads text summaries when structuredContent is %s',
    (structuredContent) => {
      expect(
        readReplay({
          structuredContent,
          content: [{ type: 'text', text: JSON.stringify(report.summary) }],
        }).summary,
      ).toEqual(report.summary)
    },
  )
  it.each(['AUTHORIZATION_REQUIRED', 'NOT_FOUND'])(
    'keeps text-only error code %s with absent, null or malformed optional diagnostics',
    (code) => {
      for (const details of [undefined, null, { status: undefined }, 'legacy diagnostics']) {
        const error = { error: { code, details } }
        expect(toolLoadError({ structuredContent: error }).code).toBe(code)
        expect(
          toolLoadError({
            structuredContent: null,
            content: [{ type: 'text', text: JSON.stringify(error) }],
          }).code,
        ).toBe(code)
        expect(
          toolLoadError({ content: [{ type: 'text', text: JSON.stringify(error) }] }).code,
        ).toBe(code)
      }
    },
  )
  it('bounds error text and prefers present structured content over text', () => {
    const content = [{ type: 'text', text: JSON.stringify({ error: { code: 'NOT_FOUND' } }) }]
    expect(
      toolLoadError({ structuredContent: { error: { code: 'AUTHORIZATION_REQUIRED' } }, content })
        .code,
    ).toBe('AUTHORIZATION_REQUIRED')
    expect(
      toolLoadError({ content: [{ type: 'text', text: ' '.repeat(16_385) + content[0]!.text }] })
        .code,
    ).toBe('REPORT_UNAVAILABLE')
    expect(toolLoadError({ content: [{ type: 'text', text: 'invalid JSON' }] }).code).toBe(
      'REPORT_UNAVAILABLE',
    )
    expect(
      toolLoadError({
        structuredContent: { error: { code: 'UPSTREAM_ERROR', details: { status: 404 } } },
      }).code,
    ).toBe('NOT_FOUND')
  })
  it('rejects identity conflicts within invalid private payloads', () => {
    expect(() =>
      readReplay({
        structuredContent: report.summary,
        _meta: { [REPORT_META]: { ...report, runId: 'aaaaaaaaaaaaaaaaaaaaaaaa' } },
      }),
    ).toThrow('identity mismatch')
  })
  it('does not expose raw tool error details', () => {
    expect(
      loadErrorMessage(
        toolLoadError({
          structuredContent: { error: { code: 'UNAUTHORIZED', message: 'private details' } },
        }),
      ),
    ).toContain('Reconnect TQX')
    expect(
      loadErrorMessage(toolLoadError({ structuredContent: { error: 'private details' } })),
    ).not.toContain('private details')
  })
})
describe('workbench recovery presets', () => {
  it('supplies all declared replays, invalid history and deterministic first-failure recovery', () => {
    for (const mode of Object.keys(recoveryCases) as (keyof typeof recoveryCases)[]) {
      const result = replayResult(report, mode)
      if (mode === 'mismatch') expect(() => readReplay(result)).toThrow('identity mismatch')
      else if (mode === 'unidentified') expect(readReplay(result).identity).toBeUndefined()
      else expect(readReplay(result).summary).toEqual(report.summary)
    }
    expect(recoveryError('auth', 1)).toBe('AUTHORIZATION_REQUIRED')
    expect(recoveryError('missing-run', 1)).toBe('NOT_FOUND')
    expect(recoveryError('retry', 1)).toBe('REPORT_UNAVAILABLE')
    expect(recoveryError('retry', 2)).toBeUndefined()
  })
})
