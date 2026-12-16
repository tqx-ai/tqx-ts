import * as v from 'valibot'

import APIs from '../config/APIs'
import { type ApiKeyVerificationResult, type HealthData } from '../schemas'
import { BalanceDataSchema, type BalanceData, UserInfoSchema, type UserInfo } from './schemas'

export type { UserInfo } from './schemas'

export interface VerifyApiKeyOptions {
  activateAgent?: boolean
}

export interface UserApi {
  verify(options?: VerifyApiKeyOptions): Promise<ApiKeyVerificationResult>
  getStatus(): Promise<HealthData>
  getUserInfo(): Promise<UserInfo>
  getBalance(): Promise<BalanceData>
}

export interface UserRequestOptions<
  TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>,
> {
  schema: TSchema
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  query?: Record<string, string | number | undefined>
  body?: unknown
  headers?: Record<string, string>
}

export type UserRequest = <TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  path: string,
  options: UserRequestOptions<TSchema>,
) => Promise<v.InferOutput<TSchema>>

export interface UserApiClientOptions {
  request: UserRequest
  verify: UserApi['verify']
  getStatus: () => Promise<HealthData>
}

export class UserApiClient implements UserApi {
  readonly #request: UserRequest
  readonly #verify: UserApi['verify']
  readonly #getStatus: () => Promise<HealthData>

  constructor(options: UserApiClientOptions) {
    this.#request = options.request
    this.#verify = options.verify
    this.#getStatus = options.getStatus
  }

  verify(options?: VerifyApiKeyOptions): Promise<ApiKeyVerificationResult> {
    return this.#verify(options)
  }

  getStatus(): Promise<HealthData> {
    return this.#getStatus()
  }

  getUserInfo(): Promise<UserInfo> {
    return this.#request(APIs.USER_INFO, { schema: UserInfoSchema })
  }

  getBalance(): Promise<BalanceData> {
    return this.#request(APIs.USER_BALANCE, { schema: BalanceDataSchema })
  }
}
