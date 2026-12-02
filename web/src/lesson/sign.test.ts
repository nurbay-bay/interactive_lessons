import { describe, expect, it } from 'vitest'
import { hmacSha256Hex, sha256 } from './sign'

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')

describe('HMAC-SHA256 for result files', () => {
  it('sha256 known vectors', () => {
    expect(hex(sha256(new TextEncoder().encode('')))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(hex(sha256(new TextEncoder().encode('a'.repeat(1000))))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3')
  })
  it('matches the server (shared vector with server/tests/test_packs.py)', () => {
    expect(hmacSha256Hex('k3y', '{"a":"привет"}')).toBe('b61d30c177d54797bbcc318cdf54c1ef024eb5f915028106d757b247cd204c45')
  })
})
