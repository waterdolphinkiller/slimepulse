# SlimePulse Code Signing Guide (SignPath Foundation & macOS Status)

SlimePulse is a free, MIT-licensed open-source project. Until paid code-signing certificates or SignPath Foundation onboarding is completed, GitHub Actions builds are reproducible from source and published with `SHA256SUMS.txt`, while OS gatekeepers display a one-time warning on first launch.

---

## 1. Free Windows Code Signing via SignPath Foundation (MIT OSS)

[SignPath Foundation](https://signpath.org/) provides free Authenticode code signing certificates for qualified open-source projects built reproducibly via GitHub Actions.

### Eligibility Checklist

- [x] OSI-approved open-source license (`LICENSE` — MIT License)
- [x] Public GitHub repository (`waterdolphinkiller/slimepulse`)
- [x] Automated, reproducible Windows NSIS build in `.github/workflows/release.yml`
- [x] Conditional SignPath step already wired into `.github/workflows/release.yml` (`signpath/github-action-submit-signing-request@v3`)

### Step-by-Step Onboarding Checklist

1. **Apply to SignPath Foundation**
   - Submit `https://github.com/waterdolphinkiller/slimepulse` at [about.signpath.io/product/open-source](https://about.signpath.io/product/open-source) (note MIT license, Tauri 2 + Rust stack, and `.github/workflows/release.yml`).
2. **Install the SignPath GitHub App**
   - Once approved, install the SignPath GitHub App on `waterdolphinkiller/slimepulse` so SignPath can verify commit & workflow origin.
3. **Configure SignPath Project & Policy**
   - In [app.signpath.io](https://app.signpath.io/), note your **Organization ID** (UUID).
   - Create project slug `slimepulse` (linked to `waterdolphinkiller/slimepulse`).
   - Create or verify artifact configuration slug (e.g., `default`) covering the Windows NSIS installer `SlimePulse_*_x64-setup.exe`.
   - Create signing policy slug `release-signing` (and optionally `test-signing` for PRs).
4. **Add GitHub Repository Variables & Secret**
   - In GitHub **Settings -> Secrets and variables -> Actions**:
     - **Variable** `SIGNPATH_ORGANIZATION_ID`: `<your SignPath organization UUID>`
     - **Variable** (optional override, defaults to `slimepulse`): `SIGNPATH_PROJECT_SLUG`
     - **Variable** (optional override, defaults to `release-signing`): `SIGNPATH_SIGNING_POLICY_SLUG`
     - **Variable** (optional override, defaults to `default`): `SIGNPATH_ARTIFACT_CONFIG_SLUG`
     - **Secret** `SIGNPATH_API_TOKEN`: API token for your SignPath submitter user
5. **Verify on Next `v*` Tag**
   - `.github/workflows/release.yml` maps `SIGNPATH_API_TOKEN` via job-level `env:` and checks `if: ${{ vars.SIGNPATH_ORGANIZATION_ID != '' && env.SIGNPATH_API_TOKEN != '' }}`.
   - When configured, Windows NSIS `.exe` builds are uploaded as a workflow artifact, signed by SignPath, replaced on the GitHub draft release **before** `SHA256SUMS.txt` and Winget/Scoop manifests are generated.
   - When NOT configured, CI skips signing cleanly and remains green.

---

## 2. macOS Notarization Status (Honest Current State)

macOS Developer ID signing and notarization require a paid Apple Developer Program account ($99/year). Until an Apple Developer ID certificate is configured:

- `src-tauri/tauri.conf.json` builds with ad-hoc local signing (`"signingIdentity": "-"`).
- `packaging/homebrew/slimepulse.rb` explicitly documents the honest one-time workaround in `caveats`:
  ```bash
  xattr -cr /Applications/SlimePulse.app
  ```
- Never claim builds are Apple-notarized or Microsoft-signed until the corresponding workflow secrets are active and a signed release tag has shipped.
