import { SUMMARY_BUDGET } from '../../../../research/backtest-report/contract'

// Hosts may keep only the bounded JSON text when replaying a historical tool result.
export function readStructuredContent(result: Record<string, unknown>): unknown {
  if (result.structuredContent != null) return result.structuredContent
  if (!Array.isArray(result.content)) return undefined
  const text = result.content.find((block) => block?.type === 'text')?.text
  if (typeof text !== 'string' || text.length > SUMMARY_BUDGET) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
