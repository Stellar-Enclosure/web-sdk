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

package=@stellar-enclosure/stellar-enclosure-web-shared
version=0.1.6
node --input-type=commonjs - "$package" "$version" <<'NODE'
const manifest = require('./packages/stellar-enclosure-web-shared/package.json')
if (manifest.name !== process.argv[2] || manifest.version !== process.argv[3]) {
  throw new Error('Unexpected shared workspace release')
}
const lock = require('./package-lock.json')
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
printf '//%s/repository/npm-hosted/:_auth=%s\n' "$nexus_host" "$push_auth" >> "$NPM_CONFIG_USERCONFIG"
unset push_auth
# The exact current CI commit was verified with its generated lock above.
npm publish --ignore-scripts --workspace "$package" --registry "$base/npm-hosted/" --access restricted
