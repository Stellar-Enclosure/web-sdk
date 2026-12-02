#!/bin/sh
set -eu
umask 077

: "${CI_PROJECT_DIR:?}" "${CI_COMMIT_SHA:?}" "${INTERNAL_CA_CRT:?}"
: "${CNPL_NEXUS_USERNAME:?}" "${CNPL_NEXUS_PASSWORD:?}"
: "${NEXUS_PUBLISHER_USER:?}" "${NEXUS_PUBLISHER_PASSWORD:?}"
test "${CI_PROJECT_PATH:-}" = stellar-enclosure/web-sdk
test "${CI_COMMIT_BRANCH:-}" = dev
test "${CI_COMMIT_REF_PROTECTED:-}" = true
test -r "$INTERNAL_CA_CRT"
cd "$CI_PROJECT_DIR"
test "$(git rev-parse HEAD)" = "$CI_COMMIT_SHA"
test -z "$(git status --porcelain)"

shared_package=@stellar-enclosure/stellar-enclosure-web-shared
shared_version=0.1.11
react_package=@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk
react_version=0.1.5
node --input-type=commonjs - "$shared_package" "$shared_version" "$react_package" "$react_version" <<'NODE'
const [sharedName, sharedVersion, reactName, reactVersion] = process.argv.slice(2)
const lock = require('./package-lock.json')
const sharedPath = 'packages/stellar-enclosure-web-shared'
const reactPath = 'packages/stellar-enclosure-tianquan-jianshen-react-sdk'
for (const [path, name, version] of [[sharedPath, sharedName, sharedVersion], [reactPath, reactName, reactVersion]]) {
  const manifest = require('./' + path + '/package.json')
  const entry = lock.packages[path]
  const link = lock.packages['node_modules/' + name]
  if (manifest.name !== name || manifest.version !== version || entry?.name !== name
      || entry.version !== version || link?.link !== true || link.resolved !== path) {
    throw new Error('Unexpected workspace release: ' + name)
  }
}
if (require('./' + reactPath + '/package.json').dependencies?.[sharedName] !== sharedVersion
    || lock.packages[reactPath].dependencies?.[sharedName] !== sharedVersion) {
  throw new Error('Unexpected React SDK shared dependency')
}
for (const pkg of Object.values(lock.packages || {})) {
  if (pkg.link || !pkg.resolved) continue
  let url
  try { url = new URL(pkg.resolved) }
  catch { throw new Error('package-lock.json has an unsupported dependency source') }
  if (url.protocol !== 'https:' || url.username || url.password ||
      !(url.hostname === 'registry.npmjs.org' ||
        (url.hostname === 'nexus.svc.internal.egon.top' && url.pathname.startsWith('/repository/npm-public/')))) {
    throw new Error('package-lock.json has an unsupported dependency source')
  }
}
NODE

mkdir -p .generated
work=$(mktemp -d "$CI_PROJECT_DIR/.generated/internal-shared-release.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export NPM_CONFIG_USERCONFIG="$work/npmrc" NPM_CONFIG_CACHE="$work/cache"
export NPM_CONFIG_CAFILE="$INTERNAL_CA_CRT" NODE_EXTRA_CA_CERTS="$INTERNAL_CA_CRT"
export NPM_CONFIG_STRICT_SSL=true NPM_CONFIG_REPLACE_REGISTRY_HOST=always NPM_CONFIG_UPDATE_NOTIFIER=false
nexus_host=nexus.svc.internal.egon.top
base="https://$nexus_host/repository"
pull_auth=$(printf '%s:%s' "$CNPL_NEXUS_USERNAME" "$CNPL_NEXUS_PASSWORD" | base64 | tr -d '\n')
printf 'registry=%s/npm-public/\nstrict-ssl=true\n//%s/repository/npm-public/:_auth=%s\n' \
  "$base" "$nexus_host" "$pull_auth" > "$NPM_CONFIG_USERCONFIG"

export PAC_CONTRACT_ARTIFACT="$work/permission-contract.jar"
contract_sha=57b2e69d04e4f73680e0cb39f1cbb5626a49eac651ef982209aedb58f1e9eb65
contract=stellar-enclosure-tianquan-jianshen-contract
printf 'header = "Authorization: Basic %s"\n' "$pull_auth" | \
  curl --config - --proto '=https' --cacert "$INTERNAL_CA_CRT" --fail --silent --show-error \
    --max-filesize 67108864 --output "$PAC_CONTRACT_ARTIFACT" \
    "$base/maven-public/top/egon/$contract/0.0.1/$contract-0.0.1.jar"
unset pull_auth
printf '%s  %s\n' "$contract_sha" "$PAC_CONTRACT_ARTIFACT" | sha256sum --check --status

npm ci --ignore-scripts --no-audit --no-fund --registry "$base/npm-public/"
export PAC_TOOLCHAIN_LOCK="$CI_PROJECT_DIR/.generated/internal-release-toolchain.lock.json"
node scripts/permission-manifest.mjs lock --mode PINNED_COMMIT --sdk-commit "$CI_COMMIT_SHA" \
  --artifact "$PAC_CONTRACT_ARTIFACT" --artifact-sha256 "$contract_sha" \
  --contract-directory permission-contract --output "$PAC_TOOLCHAIN_LOCK"
node scripts/permission-manifest.mjs prepare --lock "$PAC_TOOLCHAIN_LOCK" --artifact "$PAC_CONTRACT_ARTIFACT"
# The offline tests include rejection cases that require LOCAL_UNCOMMITTED mode.
test_lock="$CI_PROJECT_DIR/.generated/internal-test-toolchain.lock.json"
node scripts/permission-manifest.mjs lock --mode LOCAL_UNCOMMITTED \
  --artifact "$PAC_CONTRACT_ARTIFACT" --artifact-sha256 "$contract_sha" \
  --contract-directory permission-contract --output "$test_lock"
PAC_TOOLCHAIN_LOCK="$test_lock" npm test
node scripts/permission-manifest.mjs verify --lock "$PAC_TOOLCHAIN_LOCK" --purpose distribution

push_auth=$(printf '%s:%s' "$NEXUS_PUBLISHER_USER" "$NEXUS_PUBLISHER_PASSWORD" | base64 | tr -d '\n')
hosted="$base/npm-hosted/"
printf '@stellar-enclosure:registry=%s\n//%s/repository/npm-hosted/:_auth=%s\n' \
  "$hosted" "$nexus_host" "$push_auth" >> "$NPM_CONFIG_USERCONFIG"
unset push_auth

pack_integrity() {
  npm pack --ignore-scripts --offline --json --workspace "$1" --pack-destination "$work" > "$work/pack.json" || return 1
  node --input-type=commonjs - "$work/pack.json" "$1" "$2" <<'NODE'
const fs = require('node:fs')
const [file, name, version] = process.argv.slice(2)
const result = JSON.parse(fs.readFileSync(file, 'utf8'))
const pack = Array.isArray(result) && result.length === 1 ? result[0] : null
if (!pack || pack.name !== name || pack.version !== version
    || typeof pack.integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(pack.integrity)) {
  throw new Error('Unexpected local package metadata: ' + name + '@' + version)
}
console.log(pack.integrity)
NODE
}

hosted_state() {
  read_ok=true
  npm view "$1@$2" --json --prefer-online --workspaces=false --registry "$hosted" \
    > "$work/hosted.json" 2> "$work/hosted.log" || read_ok=false
  node --input-type=commonjs - "$work/hosted.json" "$1" "$2" "$CI_COMMIT_SHA" "$3" "$read_ok" <<'NODE'
const fs = require('node:fs')
const [file, name, version, commit, integrity, readOk] = process.argv.slice(2)
const target = name + '@' + version
let result
try { result = JSON.parse(fs.readFileSync(file, 'utf8')) }
catch { throw new Error('Missing structured hosted metadata for ' + target) }
if (readOk === 'true') {
  if (result?.name !== name || result.version !== version
      || result.gitHead !== commit || result.dist?.integrity !== integrity) {
    throw new Error('Hosted version does not match the verified commit and package: ' + target)
  }
  console.log('present')
} else {
  const code = result?.error?.code
  if (code !== 'E404') {
    const hint = typeof code === 'string' && /^E[A-Z0-9]+$/.test(code) ? ' (' + code + ')' : ''
    throw new Error('Unable to establish that the hosted version is absent: ' + target + hint)
  }
  console.log('absent')
}
NODE
}

publish_workspace() {
  case "$4" in
    present)
      printf 'Verified existing hosted version %s@%s\n' "$1" "$2"
      ;;
    absent)
      npm publish --ignore-scripts --workspace "$1" --registry "$hosted" --access restricted --force=false
      if [ "$(hosted_state "$1" "$2" "$3")" != present ]; then
        printf 'Could not verify the newly published version %s@%s\n' "$1" "$2" >&2
        return 1
      fi
      ;;
    *) return 1 ;;
  esac
}

# Verify both immutable targets before the first write. Publish the dependency first.
shared_integrity=$(pack_integrity "$shared_package" "$shared_version")
react_integrity=$(pack_integrity "$react_package" "$react_version")
shared_state=$(hosted_state "$shared_package" "$shared_version" "$shared_integrity")
react_state=$(hosted_state "$react_package" "$react_version" "$react_integrity")
publish_workspace "$shared_package" "$shared_version" "$shared_integrity" "$shared_state"
publish_workspace "$react_package" "$react_version" "$react_integrity" "$react_state"
