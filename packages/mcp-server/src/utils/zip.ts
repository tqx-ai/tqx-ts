import { deflateRawSync } from 'node:zlib'

const DOS_TIME = 0x0000
// 2000-01-01 in MS-DOS date format keeps archives deterministic across builds and hosts.
const DOS_DATE = ((2000 - 1980) << 9) | (1 << 5) | 1
const UTF8_FLAG = 0x0800
const ZIP_VERSION = 20

const crcTable = new Uint32Array(256)
for (let index = 0; index < 256; index += 1) {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  crcTable[index] = value >>> 0
}

function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff
  for (const byte of bytes) {
    value = crcTable[(value ^ byte) & 0xff]! ^ (value >>> 8)
  }
  return (value ^ 0xffffffff) >>> 0
}

function assertSafeArchivePath(path: string): void {
  if (!path || path.startsWith('/') || path.endsWith('/') || path.includes('\\')) {
    throw new Error(`Invalid archive entry path: ${path}`)
  }
  const segments = path.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`Invalid archive entry path: ${path}`)
  }
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0
  for (const chunk of chunks) total += chunk.byteLength
  const output = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.byteLength
  }
  return output
}

/** Build a deterministic PKZIP 2.0 archive from UTF-8 file paths and raw bytes. */
export function createDeterministicZip(files: Readonly<Record<string, Uint8Array>>): Uint8Array {
  const encoder = new TextEncoder()
  const entries = Object.keys(files).toSorted()
  if (entries.length > 0xffff) {
    throw new Error(`Too many archive entries: ${entries.length}`)
  }

  const localChunks: Uint8Array[] = []
  const centralChunks: Uint8Array[] = []
  let localOffset = 0
  let centralSize = 0

  for (const name of entries) {
    assertSafeArchivePath(name)
    const data = files[name]!
    const nameBytes = encoder.encode(name)
    const checksum = crc32(data)
    const deflated = deflateRawSync(data, { level: 9 })
    const useDeflate = deflated.byteLength < data.byteLength
    const method = useDeflate ? 8 : 0
    const body = useDeflate ? deflated : data

    const localHeader = new Uint8Array(30)
    const localView = new DataView(localHeader.buffer)
    localView.setUint32(0, 0x04034b50, true)
    localView.setUint16(4, ZIP_VERSION, true)
    localView.setUint16(6, UTF8_FLAG, true)
    localView.setUint16(8, method, true)
    localView.setUint16(10, DOS_TIME, true)
    localView.setUint16(12, DOS_DATE, true)
    localView.setUint32(14, checksum, true)
    localView.setUint32(18, body.byteLength, true)
    localView.setUint32(22, data.byteLength, true)
    localView.setUint16(26, nameBytes.byteLength, true)
    localView.setUint16(28, 0, true)

    localChunks.push(localHeader, nameBytes, body)

    const centralHeader = new Uint8Array(46)
    const centralView = new DataView(centralHeader.buffer)
    centralView.setUint32(0, 0x02014b50, true)
    centralView.setUint16(4, ZIP_VERSION, true)
    centralView.setUint16(6, ZIP_VERSION, true)
    centralView.setUint16(8, UTF8_FLAG, true)
    centralView.setUint16(10, method, true)
    centralView.setUint16(12, DOS_TIME, true)
    centralView.setUint16(14, DOS_DATE, true)
    centralView.setUint32(16, checksum, true)
    centralView.setUint32(20, body.byteLength, true)
    centralView.setUint32(24, data.byteLength, true)
    centralView.setUint16(28, nameBytes.byteLength, true)
    centralView.setUint16(30, 0, true)
    centralView.setUint16(32, 0, true)
    centralView.setUint16(34, 0, true)
    centralView.setUint16(36, 0, true)
    centralView.setUint32(38, 0, true)
    centralView.setUint32(42, localOffset, true)

    centralChunks.push(centralHeader, nameBytes)

    localOffset += localHeader.byteLength + nameBytes.byteLength + body.byteLength
    centralSize += centralHeader.byteLength + nameBytes.byteLength
  }

  const endRecord = new Uint8Array(22)
  const endView = new DataView(endRecord.buffer)
  endView.setUint32(0, 0x06054b50, true)
  endView.setUint16(4, 0, true)
  endView.setUint16(6, 0, true)
  endView.setUint16(8, entries.length, true)
  endView.setUint16(10, entries.length, true)
  endView.setUint32(12, centralSize, true)
  endView.setUint32(16, localOffset, true)
  endView.setUint16(20, 0, true)

  return concatBytes([...localChunks, ...centralChunks, endRecord])
}
