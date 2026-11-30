import * as v from 'valibot'

import {
  REPORT_META,
  summarySchema,
  viewInput,
} from '../../../../research/backtest-report/contract'
import type { Identity, Summary } from '../../../../research/backtest-report/contract'
import { identityKey } from '../format'
import { ReportLoadError } from './load-error'
import { readStructuredContent } from './tool-content'

export interface Replay {
  identity?: Identity
  summary?: Summary
  reason: 'missing' | 'incompatible'
}
const identitySchema = v.object(viewInput.entries)
const object = v.record(v.string(), v.unknown())

// Historical hosts may replay the bounded summary without the private UI payload.
export function readReplay(result: Record<string, unknown>): Replay {
  const value = readStructuredContent(result)
  const parsed = v.safeParse(summarySchema, value)
  const id = v.safeParse(identitySchema, value)
  const meta = v.safeParse(object, result['_meta'])
  const payload = meta.success ? meta.output[REPORT_META] : undefined
  const report = v.safeParse(object, payload)
  const reportId = v.safeParse(identitySchema, payload)
  const summaryId = v.safeParse(identitySchema, report.success ? report.output.summary : undefined)
  const ids = [id, reportId, summaryId].flatMap((candidate) =>
    candidate.success ? [candidate.output] : [],
  )
  if (ids.some((candidate) => identityKey(candidate) !== identityKey(ids[0]!)))
    throw new ReportLoadError('IDENTITY_MISMATCH')
  return {
    // An incompatible private payload must never become the recovery identity.
    identity: id.success ? id.output : undefined,
    summary: parsed.success ? parsed.output : undefined,
    reason: payload === undefined ? 'missing' : 'incompatible',
  }
}
