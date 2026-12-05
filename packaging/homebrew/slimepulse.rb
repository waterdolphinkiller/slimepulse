# Homebrew Cask template for macOS one-liner installation:
#   brew install --cask --no-quarantine waterdolphinkiller/tap/slimepulse
#
# Publish to https://github.com/waterdolphinkiller/homebrew-tap at Casks/slimepulse.rb
# and update `version` + `sha256` from SHA256SUMS.txt on each GitHub Release.

cask "slimepulse" do
  version "6.4.0"
  sha256 :no_check

  url "https://github.com/waterdolphinkiller/slimepulse/releases/download/v#{version}/SlimePulse_#{version}_universal.dmg"
  name "SlimePulse"
  desc "3D optical jelly desktop pet for Claude Code, Codex CLI, Cursor, Windsurf & Antigravity"
  homepage "https://waterdolphinkiller.github.io/slimepulse/"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "SlimePulse.app"

  zap trash: [
    "~/.slimepulse",
    "~/.slimepulse_pos.json",
    "~/Library/LaunchAgents/dev.slimepulse.app.plist",
    "~/Library/WebKit/dev.slimepulse.app",
  ]
end
