import { describe, expect, it } from 'vitest'

import { loadMcpConfig } from '../src/config'
import { testEnvironment } from './helpers/oauth'

describe('MCP OAuth configuration', () => {
  it('normalizes a frontend origin and allows development HTTP', () => {
    expect(
      loadMcpConfig({ ...testEnvironment, TQX_WEB_BASE_URL: ' https://web.example.test/ ' })
        .webBaseUrl,
    ).toBe('https://web.example.test')
    expect(
      loadMcpConfig({ ...testEnvironment, TQX_WEB_BASE_URL: 'http://localhost:3000' }).webBaseUrl,
    ).toBe('http://localhost:3000')
  })
  it.each([
    '',
    'invalid',
    'javascript:alert(1)',
    'https://user:secret@web.example.test',
    'https://web.example.test/path',
    'https://web.example.test?secret',
    'https://web.example.test#hash',
  ])('rejects invalid frontend origin %s without echoing it', (url) => {
    expect(() => loadMcpConfig({ ...testEnvironment, TQX_WEB_BASE_URL: url })).toThrow(
      '[mcp-config] Invalid or missing TQX_WEB_BASE_URL',
    )
  })
  it('requires HTTPS frontend origins in production', () => {
    expect(() =>
      loadMcpConfig({
        ...testEnvironment,
        NODE_ENV: 'production',
        TQX_WEB_BASE_URL: 'http://localhost:3000',
      }),
    ).toThrow('TQX_WEB_BASE_URL')
  })
  it('normalizes public URLs and explicit comma-separated allowlists', () => {
    expect(
      loadMcpConfig({
        ...testEnvironment,
        TQX_MCP_RESOURCE_URL: 'https://mcp.example.test/mcp/',
        TQX_MCP_ALLOWED_HOSTS: ' MCP.example.test,127.0.0.1',
        TQX_MCP_ALLOWED_ORIGINS: 'http://localhost:6274/,http://localhost:6274',
      }),
    ).toEqual({
      webBaseUrl: 'https://www.tqx.ai',
      resourceUrl: 'https://mcp.example.test/mcp',
      pluginName: 'tqx-agent-plugin',
      issuer: 'https://auth.example.test',
      allowedHosts: ['mcp.example.test', '127.0.0.1'],
      allowedOrigins: ['http://localhost:6274'],
    })
  })

  it('uses the configured hosted plugin name', () => {
    expect(
      loadMcpConfig({ ...testEnvironment, TQX_MCP_PLUGIN_NAME: ' tqx-uat-plugin ' }).pluginName,
    ).toBe('tqx-uat-plugin')
  })

  it('accepts a display name with spaces and trims surrounding whitespace', () => {
    expect(
      loadMcpConfig({ ...testEnvironment, TQX_MCP_DISPLAY_NAME: ' TQX UAT ' }).displayName,
    ).toBe('TQX UAT')
    expect(loadMcpConfig(testEnvironment).displayName).toBeUndefined()
    expect(() => loadMcpConfig({ ...testEnvironment, TQX_MCP_DISPLAY_NAME: ' ' })).toThrow(
      '[mcp-config] Invalid or missing TQX_MCP_DISPLAY_NAME',
    )
  })

  it.each(['', 'TQX', '../tqx', 'tqx--uat', 'a'.repeat(65)])(
    'rejects invalid hosted plugin name %j',
    (name) => {
      expect(() => loadMcpConfig({ ...testEnvironment, TQX_MCP_PLUGIN_NAME: name })).toThrow(
        '[mcp-config] Invalid or missing TQX_MCP_PLUGIN_NAME',
      )
    },
  )

  it.each(Object.keys(testEnvironment))('requires explicit %s without echoing values', (name) => {
    expect(() => loadMcpConfig({ ...testEnvironment, [name]: undefined })).toThrow(name)
  })

  it.each([
    'ftp://auth.example.test',
    'https://user:secret@auth.example.test',
    'https://auth.example.test#',
    'https://auth.example.test?key=secret',
    'not-a-url-secret',
  ])('rejects unsafe issuer configuration %s', (issuer) => {
    expect(() => loadMcpConfig({ ...testEnvironment, TQX_MCP_OAUTH_ISSUER: issuer })).toThrow(
      '[mcp-config] Invalid or missing TQX_MCP_OAUTH_ISSUER',
    )
  })

  it.each(['*', 'https://mcp.example.test', 'mcp.example.test:443', 'user@host', 'a,,b'])(
    'rejects host allowlist %s',
    (hosts) => {
      expect(() => loadMcpConfig({ ...testEnvironment, TQX_MCP_ALLOWED_HOSTS: hosts })).toThrow(
        'TQX_MCP_ALLOWED_HOSTS',
      )
    },
  )

  it.each([
    '*',
    'null',
    'https://example.test/path',
    'ftp://example.test',
    'https://example.test,,',
  ])('rejects origin allowlist %s', (origins) => {
    expect(() => loadMcpConfig({ ...testEnvironment, TQX_MCP_ALLOWED_ORIGINS: origins })).toThrow(
      'TQX_MCP_ALLOWED_ORIGINS',
    )
  })

  it('allows an explicitly empty origin list for native clients', () => {
    expect(
      loadMcpConfig({ ...testEnvironment, TQX_MCP_ALLOWED_ORIGINS: '' }).allowedOrigins,
    ).toEqual([])
  })

  it('allows loopback HTTP only outside production', () => {
    const environment = {
      ...testEnvironment,
      TQX_MCP_RESOURCE_URL: 'http://127.0.0.1:61102/mcp',
      TQX_MCP_OAUTH_ISSUER: 'http://localhost:26823',
    }
    expect(loadMcpConfig(environment).issuer).toBe('http://localhost:26823')
    expect(() => loadMcpConfig({ ...environment, NODE_ENV: 'production' })).toThrow(
      'TQX_MCP_RESOURCE_URL',
    )
  })

  it.each([undefined, 'development', 'test'])(
    'allows HTTP resources, issuers and browser origins outside production (%s)',
    (nodeEnv) => {
      expect(
        loadMcpConfig({
          NODE_ENV: nodeEnv,
          TQX_MCP_RESOURCE_URL: 'http://192.0.2.3:3001/mcp/',
          TQX_MCP_OAUTH_ISSUER: 'http://auth.example.test:26823/',
          TQX_MCP_ALLOWED_HOSTS: '192.0.2.3',
          TQX_MCP_ALLOWED_ORIGINS: 'http://[2001:db8::3]:6274/',
        }),
      ).toEqual({
        webBaseUrl: 'https://www.tqx.ai',
        resourceUrl: 'http://192.0.2.3:3001/mcp',
        pluginName: 'tqx-agent-plugin',
        issuer: 'http://auth.example.test:26823',
        allowedHosts: ['192.0.2.3'],
        allowedOrigins: ['http://[2001:db8::3]:6274'],
      })
    },
  )

  it.each([
    ['TQX_MCP_RESOURCE_URL', 'http://192.0.2.3:3001/mcp'],
    ['TQX_MCP_OAUTH_ISSUER', 'http://auth.example.test:26823'],
    ['TQX_MCP_ALLOWED_ORIGINS', 'http://192.0.2.3:6274'],
  ])('rejects HTTP %s in production', (name, value) => {
    expect(() =>
      loadMcpConfig({
        ...testEnvironment,
        NODE_ENV: 'production',
        TQX_MCP_ALLOWED_ORIGINS: 'https://mcp.example.test',
        [name]: value,
      }),
    ).toThrow(`[mcp-config] Invalid or missing ${name}`)
  })

  it.each([
    'http://user:secret@auth.example.test',
    'http://auth.example.test?',
    'http://auth.example.test#',
  ])('rejects credentials, query and fragment in development HTTP URLs (%s)', (issuer) => {
    expect(() =>
      loadMcpConfig({
        ...testEnvironment,
        NODE_ENV: 'development',
        TQX_MCP_OAUTH_ISSUER: issuer,
      }),
    ).toThrow('[mcp-config] Invalid or missing TQX_MCP_OAUTH_ISSUER')
  })

  it('requires HTTPS browser origins in production', () => {
    expect(() => loadMcpConfig({ ...testEnvironment, NODE_ENV: 'production' })).toThrow(
      'TQX_MCP_ALLOWED_ORIGINS',
    )
  })
})
