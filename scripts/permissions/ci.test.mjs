import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyArtifact, ciMain } from './ci.mjs'
import { canonicalJson, manifestDigests, sha256 } from './canonicalize.mjs'
import { contract, lockFile } from './test-support.mjs'

const ROOT_MANIFEST = 'META-INF/permissions/manifest-v1.json'
const BOOT_MANIFEST = 'BOOT-INF/classes/' + ROOT_MANIFEST

// Fixture JARs are ZIP archives with uncompressed entries and fixed DOS timestamps.
const writeManifestJar = async (path, manifest, entryNames) => {
  const contents = Buffer.from(canonicalJson(manifest))
  const crc = crc32(contents)
  const localRecords = []
  const directoryRecords = []
  let offset = 0
  for (const entryName of entryNames) {
    const name = Buffer.from(entryName)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x21, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(contents.length, 18)
    local.writeUInt32LE(contents.length, 22)
    local.writeUInt16LE(name.length, 26)
    localRecords.push(local, name, contents)

    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0)
    directory.writeUInt16LE(20, 4)
    directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x21, 14)
    directory.writeUInt32LE(crc, 16)
    directory.writeUInt32LE(contents.length, 20)
    directory.writeUInt32LE(contents.length, 24)
    directory.writeUInt16LE(name.length, 28)
    directory.writeUInt32LE(offset, 42)
    directoryRecords.push(directory, name)

    offset += local.length + name.length + contents.length
  }
  const centralDirectory = Buffer.concat(directoryRecords)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entryNames.length, 8)
  end.writeUInt16LE(entryNames.length, 10)
  end.writeUInt32LE(centralDirectory.length, 12)
  end.writeUInt32LE(offset, 16)
  await writeFile(path, Buffer.concat([...localRecords, centralDirectory, end]))
}

const fixture = async context => {
  const root = await mkdtemp(join(tmpdir(), 'permission-artifact-'))
  context.after(() => rm(root, {recursive: true, force: true}))
  const manifest = structuredClone(contract.manifest)
  const artifact = join(root, 'producer.jar')
  await writeManifestJar(artifact, manifest, [ROOT_MANIFEST])
  const {canonical: _canonical, ...digests} = manifestDigests(manifest)
  const evidence = {schemaVersion: '1.0', producerId: manifest.producer.id, artifactFile: 'producer.jar', artifactDigest: sha256(await readFile(artifact)),
    ...digests, artifact: manifest.artifact, modules: manifest.producer.scannedModules.map(module => ({module, kind: 'COMPILED_DIRECTORY', inputDigest: 'a'.repeat(64)})), boundary: 'unit fixture'}
  const evidenceFile = join(root, 'evidence.json'); await writeFile(evidenceFile, JSON.stringify(evidence))
  const manifestFile = join(root, 'manifest.json'); await writeFile(manifestFile, JSON.stringify(manifest))
  return {root, artifact, evidenceFile, manifestFile, evidence, manifest,
    options: {artifact, evidenceFile, manifestFile, lockFile, cwd: root, repository: () => ({head: manifest.artifact.commit, dirty: true})}}
}

test('CI binds one embedded FULL manifest, final bytes and actual producer commit', async context => {
  const value = await fixture(context)
  const result = await verifyArtifact(value.options)
  assert.equal(result.result.status, 'VERIFIED_ARTIFACT')
  assert.equal(result.result.mode, 'LOCAL_UNCOMMITTED')
  assert.equal(result.result.workingTreeChanged, true)
  await assert.rejects(verifyArtifact({...value.options, repository: () => ({head: 'f'.repeat(40), dirty: false})}), /REPOSITORY/)
  await writeFile(value.evidenceFile, JSON.stringify({...value.evidence, artifactDigest: 'b'.repeat(64)}))
  await assert.rejects(verifyArtifact(value.options), /DIGEST_MISMATCH/)
})

test('two competing root and Boot manifests are rejected even when the archive digest matches', async context => {
  const value = await fixture(context)
  await writeManifestJar(value.artifact, value.manifest, [ROOT_MANIFEST, BOOT_MANIFEST])
  await writeFile(value.evidenceFile, JSON.stringify({...value.evidence, artifactDigest: sha256(await readFile(value.artifact))}))
  await assert.rejects(verifyArtifact(value.options), /ONE_FULL_MANIFEST/)
})

test('CI register and activate reject LOCAL tools before reading targets or credentials', async () => {
  for (const phase of ['register', 'activate']) await assert.rejects(ciMain(['--phase', phase, '--lock', lockFile]), /LOCAL_UNCOMMITTED_ONLINE_FORBIDDEN/)
})
