#!/usr/bin/env bash
# Run only on a trusted personal machine. Never print or paste the keystore.
set -euo pipefail
umask 077
repo=ndrewA/learnharness-android
dir="$HOME/.local/share/learnharness-signing"
for tool in gh keytool openssl base64; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. Install gh, openssl and openjdk-17-jre-headless first."; exit 1; }
done
if ! gh auth status --hostname github.com >/dev/null 2>&1; then
  gh auth login --hostname github.com --git-protocol https --web
fi
[[ "$(gh api user --jq .login)" == ndrewA ]] || { echo 'Sign into GitHub as ndrewA first.'; exit 1; }
mkdir -p "$dir"
chmod 700 "$dir"
cd "$dir"
existing=$(gh secret list --repo "$repo")
if grep -Eq '^LH_(KEYSTORE|STOREPASS)[[:space:]]' <<<"$existing"; then
  echo 'Signing secrets already exist. Refusing to replace them.'
  exit 1
fi
if [[ ! -e release.p12 && ! -e password ]]; then
  openssl rand -hex 32 > password
  keytool -genkeypair -alias learnharness -keyalg RSA -keysize 3072 -dname CN=LearnHarnessPersonal \
    -validity 12000 -storetype PKCS12 -keystore release.p12 -storepass:file password
fi
keytool -list -keystore release.p12 -storepass:file password -alias learnharness
echo "Back up $dir privately. Losing these files may prevent future updates."
base64 -w0 release.p12 | gh secret set LH_KEYSTORE --repo "$repo"
gh secret set LH_STOREPASS --repo "$repo" < password
gh workflow run ci.yml --repo "$repo" --ref main
echo 'Build requested. See https://github.com/ndrewA/learnharness-android/actions/workflows/ci.yml'
