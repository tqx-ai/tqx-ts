import * as v from 'valibot'

import { nullableString } from './utils/schema-utils'

export const ApiEnvelopeSchema = v.looseObject({
  code: v.string(),
  message: v.string(),
  data: v.unknown(),
  request_id: nullableString,
  timestamp: v.number(),
})

export const ApiKeyVerificationDataSchema = v.looseObject({
  valid: v.literal(true),
  trading_access: v.optional(
    v.object({
      account_scope: v.picklist(['none', 'single', 'all']),
      scopes: v.array(v.picklist(['trade:read', 'order:write', 'ranking:read'])),
      account_count: v.nullable(v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
      agent_ids: v.nullable(v.array(v.string())),
    }),
  ),
})

export const HealthDataSchema = v.looseObject({
  status: v.string(),
  service: v.string(),
  version: v.string(),
})

export type ApiKeyVerificationData = v.InferOutput<typeof ApiKeyVerificationDataSchema>
export type ApiKeyVerificationResult = ApiKeyVerificationData & { message: string }
export type HealthData = v.InferOutput<typeof HealthDataSchema>
