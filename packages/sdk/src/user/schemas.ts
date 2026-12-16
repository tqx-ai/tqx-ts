import * as v from 'valibot'

const balanceValueSchema = v.union([v.string(), v.number()])

const balanceSourceSchema = v.union([
  v.looseObject({
    balance: balanceValueSchema,
  }),
  v.looseObject({
    computingPower: balanceValueSchema,
  }),
  v.looseObject({
    computing_power: balanceValueSchema,
  }),
])

export const BalanceDataSchema = v.pipe(
  balanceSourceSchema,
  v.transform((value) => ({
    balance:
      'balance' in value
        ? value.balance
        : 'computingPower' in value
          ? value.computingPower
          : value.computing_power,
  })),
)

export type BalanceData = v.InferOutput<typeof BalanceDataSchema>

const profileText = v.optional(v.nullable(v.pipe(v.string(), v.maxLength(2048))), null)
export const UserInfoSchema = v.pipe(
  v.object({
    id: v.union([
      v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
      v.pipe(v.string(), v.regex(/^[1-9]\d{0,18}$/)),
    ]),
    email: profileText,
    username: profileText,
    avatarUrl: v.optional(v.nullable(v.pipe(v.string(), v.maxLength(4096))), null),
  }),
  v.transform(({ id, ...profile }) => ({ uid: String(id), ...profile })),
)
export type UserInfo = v.InferOutput<typeof UserInfoSchema>
