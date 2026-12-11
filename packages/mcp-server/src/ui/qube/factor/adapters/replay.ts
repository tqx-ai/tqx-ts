import * as v from 'valibot'

import {
  FACTOR_REPORT_META,
  factorChartPreviewSchema,
  factorSummarySchema,
  factorViewInput,
} from '../../../../research/factor-report/contract'
import type {
  FactorIdentity,
  FactorReport,
  FactorSummary,
} from '../../../../research/factor-report/contract'
import { ReportLoadError } from '../../backtest/adapters/load-error'
import { readStructuredContent } from '../../backtest/adapters/tool-content'
import { identityKey } from '../format'

export interface FactorReplay {
  identity?: FactorIdentity
  summary?: FactorSummary
  preview?: FactorReport
  reason: 'missing' | 'incompatible'
}

const identitySchema = v.object(factorViewInput.entries)
const object = v.record(v.string(), v.unknown())
const previewSchema = v.object({ chartPreview: factorChartPreviewSchema })

export function readFactorReplay(result: Record<string, unknown>): FactorReplay {
  const value = readStructuredContent(result)
  const parsed = v.safeParse(factorSummarySchema, value)
  const id = v.safeParse(identitySchema, value)
  const meta = v.safeParse(object, result['_meta'])
  const payload = meta.success ? meta.output[FACTOR_REPORT_META] : undefined
  const report = v.safeParse(object, payload)
  const reportId = v.safeParse(identitySchema, payload)
  const summaryId = v.safeParse(identitySchema, report.success ? report.output.summary : undefined)
  const ids = [id, reportId, summaryId].flatMap((candidate) =>
    candidate.success ? [candidate.output] : [],
  )
  if (ids.some((candidate) => identityKey(candidate) !== identityKey(ids[0]!)))
    throw new ReportLoadError('IDENTITY_MISMATCH')
  const summary = parsed.success ? parsed.output : undefined
  const replay: FactorReplay = {
    // An incompatible private payload must never become the recovery identity.
    identity: id.success ? id.output : undefined,
    summary,
    reason: payload === undefined ? 'missing' : 'incompatible',
  }
  if (summary?.sections.chart.state !== 'ready') return replay
  const preview = v.safeParse(previewSchema, value)
  if (!preview.success) return replay
  return {
    ...replay,
    preview: {
      schemaVersion: summary.schemaVersion,
      type: summary.type,
      analysisId: summary.analysisId,
      operation: 'overview',
      factorUrl: summary.factorUrl,
      summary,
      chart: preview.output.chartPreview,
    },
  }
}
