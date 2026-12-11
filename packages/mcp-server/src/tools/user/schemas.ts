import * as v from 'valibot'

import { SUPPORTED_SCOPES } from '../../auth/scopes'

const optionalNullableText = v.optional(v.nullable(v.pipe(v.string(), v.maxLength(2048))), null)
const optionalNullableUrl = v.optional(v.nullable(v.pipe(v.string(), v.maxLength(4096))), null)
const upstreamUserId = v.pipe(
  v.union([
    v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
    v.pipe(v.string(), v.regex(/^[1-9]\d{0,18}$/)),
  ]),
  v.transform(String),
)

export const userInfoInput = v.strictObject({})

export const userInfoResponseSchema = v.object({
  id: upstreamUserId,
  email: optionalNullableText,
  username: optionalNullableText,
  avatarUrl: optionalNullableUrl,
})

export const userInfoOutputSchema = v.object({
  uid: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
  email: optionalNullableText,
  username: optionalNullableText,
  avatarUrl: optionalNullableUrl,
  scopes: v.array(v.picklist(SUPPORTED_SCOPES)),
})

export type UserInfo = v.InferOutput<typeof userInfoOutputSchema>
