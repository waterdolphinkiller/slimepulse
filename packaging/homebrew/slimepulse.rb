# Homebrew Cask for SlimePulse (macOS Universal: Apple Silicon & Intel)
# Tap repo: https://github.com/waterdolphinkiller/homebrew-tap (Casks/slimepulse.rb)
# Install:
#   brew tap waterdolphinkiller/tap
#   brew install --cask slimepulse
#
# Release automation injects the real DMG `version` and `sha256` from SHA256SUMS.txt
# via `node scripts/update-package-manifests.mjs`.

cask "slimepulse" do
  version "6.5.0"
  sha256 "REPLACE_WITH_RELEASE_SHA256"

  url "https://github.com/waterdolphinkiller/slimepulse/releases/download/v#{version}/SlimePulse_#{version}_universal.dmg"
  name "SlimePulse"
  desc "3D optical jelly desktop pet and visual lie-detector for AI coding agents"
  homepage "https://waterdolphinkiller.github.io/slimepulse/"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "SlimePulse.app"

  caveats <<~EOS
    SlimePulse is not signed or notarized with a paid Apple Developer ID certificate yet.
    If macOS warns on first launch or says the app is damaged, clear the quarantine attribute once:
      xattr -cr /Applications/SlimePulse.app
  EOS

  zap trash: [
    "~/.slimepulse",
    "~/.slimepulse_pos.json",
    "~/Library/LaunchAgents/dev.slimepulse.app.plist",
    "~/Library/WebKit/dev.slimepulse.app",
  ]
end
