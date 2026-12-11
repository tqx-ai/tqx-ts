import APIs from '../config/APIs'
import { ResearchError } from './errors'
import type { ResearchRequest } from './gateway'

type Request = (input: ResearchRequest) => Promise<Record<string, unknown>>

export async function readFactorAnalysis(request: Request, analysisId: string) {
  const raw = await request({ path: `${APIs.RESEARCH_FACTOR_ANALYSES}/${analysisId}` })
  if (raw.id !== analysisId)
    throw new ResearchError('INVALID_RESPONSE', 'Research response identity mismatch')
  return raw
}
