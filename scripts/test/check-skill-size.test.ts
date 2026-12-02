import { describe, expect, it } from 'vitest'

import { skillSizeErrors } from '../check-skill-size'

describe('Skill size limits', () => {
  const maxFile = new Uint8Array(100_000)
  const maxSkill = {
    'skills/example/SKILL.md': maxFile,
    'skills/example/references/first.md': maxFile,
    'skills/example/references/second.md': maxFile,
    'skills/example/scripts/example.ts': maxFile,
  }

  it('accepts files and Skills at the limits and counts each Skill separately', () => {
    expect(skillSizeErrors({ ...maxSkill, 'skills/other/SKILL.md': maxFile })).toEqual([])
  })

  it('reports files over the limit using UTF-8 bytes', () => {
    const text = Buffer.from('\u4e2d'.repeat(33_333) + 'ab')
    expect(skillSizeErrors({ 'skills/example/SKILL.md': text })).toEqual([
      'skills/example/SKILL.md: 100001 bytes exceeds the 100000-byte file limit',
    ])
  })

  it('reports a Skill over the total limit even when each file fits', () => {
    expect(
      skillSizeErrors({
        ...maxSkill,
        'skills/example/references/extra.md': new Uint8Array(1),
      }),
    ).toEqual(['skills/example: 400001 bytes exceeds the 400000-byte Skill limit'])
  })

  it('excludes documented resource types and known dependency lock files', () => {
    const oversizedResource = new Uint8Array(400_001)
    expect(
      skillSizeErrors({
        ...maxSkill,
        'skills/example/assets/icon.PNG': oversizedResource,
        'skills/example/scripts/package-lock.json': oversizedResource,
      }),
    ).toEqual([])
  })
})
