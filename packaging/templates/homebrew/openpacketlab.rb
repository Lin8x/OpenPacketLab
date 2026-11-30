cask "openpacketlab" do
  version "{{VERSION}}"
  sha256 "{{SHA256:OpenPacketLab-macOS.dmg}}"

  url "https://github.com/Lin8x/OpenPacketLab/releases/download/v#{version}/OpenPacketLab-macOS.dmg"
  name "OpenPacketLab"
  desc "Open-source network simulator and teaching lab"
  homepage "https://github.com/Lin8x/OpenPacketLab"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :catalina"

  app "OpenPacketLab.app"

  # The app isn't notarized by Apple yet, so macOS would refuse to open it. Installing it through this tap means you
  # chose to trust it, so the download's quarantine flag is removed. To check the download first, see
  # https://github.com/Lin8x/OpenPacketLab/blob/main/docs/verify.md
  postflight do
    system_command "/usr/bin/xattr", args: ["-dr", "com.apple.quarantine", "#{appdir}/OpenPacketLab.app"]
  end

  zap trash: [
    "~/Library/Application Support/io.github.lin8x.openpacketlab",
    "~/Library/Caches/io.github.lin8x.openpacketlab",
    "~/Library/Saved Application State/io.github.lin8x.openpacketlab.savedState",
    "~/Library/WebKit/io.github.lin8x.openpacketlab",
  ]
end
