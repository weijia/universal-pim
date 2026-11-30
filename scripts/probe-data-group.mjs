/**
 * Connect V2 本地数据组探针。只在临时目录中验证真实写读、stat 和同步 FS 适配器。
 * 用法：node scripts/probe-data-group.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { connectV2, getUiConnection } from 'zen-fs-config'
import { wrapSyncFs } from '../src/services/storageService.js'

const NEEDED = ['readFile', 'writeFile', 'readdir', 'mkdir', 'stat', 'unlink', 'rename', 'exists']
const folderPath = mkdtempSync(join(tmpdir(), 'pim-data-group-v2-'))
const appId = `universal-pim-probe-${process.pid}`

let repo = null

try {
  repo = await connectV2(appId, { folderPath })
  const group = await repo.getDefaultDataGroup()
  const fs = wrapSyncFs(group.fs.promises)

  const out = {
    appId,
    folderPath,
    groupId: group.id,
    fsPromises: Object.fromEntries(NEEDED.map((method) => [method, typeof fs[method]]))
  }
  out.missing = NEEDED.filter((method) => typeof fs[method] !== 'function')
  assert.deepEqual(out.missing, [])

  await fs.mkdir('/sync/probe', { recursive: true })
  const payload = JSON.stringify({ probe: true, at: Date.now() })
  await fs.writeFile('/sync/probe/data.json', payload)

  const readBack = await fs.readFile('/sync/probe/data.json', 'utf8')
  const readWithoutEncoding = await fs.readFile('/sync/probe/data.json')
  const stat = await fs.stat('/sync/probe/data.json')
  const list = await fs.readdir('/sync/probe')

  assert.equal(readBack, payload)
  assert.equal(readWithoutEncoding, payload)
  assert.equal(stat.isFile(), true)
  assert.equal(stat.isDirectory(), false)
  assert.equal(stat.size, payload.length)
  assert.ok(Number.isFinite(stat.mtimeMs ?? stat.mtime?.getTime()))
  assert.deepEqual(list, ['data.json'])

  await fs.rename('/sync/probe/data.json', '/sync/probe/data2.json')
  assert.equal(await fs.exists('/sync/probe/data2.json'), true)
  assert.equal(await fs.exists('/sync/probe/data.json'), false)
  await fs.unlink('/sync/probe/data2.json')
  assert.deepEqual(await fs.readdir('/sync/probe'), [])

  const flushResults = await group.flush()
  assert.ok(flushResults.every((result) => result.errors.length === 0 && result.conflicts.length === 0))

  out.roundtrip = {
    ok: true,
    readType: typeof readBack,
    decodedReadWithoutEncoding: readWithoutEncoding === payload,
    stat: {
      isFile: stat.isFile(),
      isDirectory: stat.isDirectory(),
      size: stat.size,
      mtimeMs: stat.mtimeMs ?? stat.mtime?.getTime()
    },
    flushPairs: flushResults.length
  }

  console.log(JSON.stringify(out, null, 2))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  try {
    if (repo) await getUiConnection(repo).repo?.dispose()
  } catch {}
  rmSync(folderPath, { recursive: true, force: true })
}
