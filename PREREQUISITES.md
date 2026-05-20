# Prerequisites

This is a macOS-only local tool. Before running the app, install the following system dependencies.

## Node.js dependencies

```bash
npm install
```

## System tools

All system tools are installed via [Homebrew](https://brew.sh). If you don't have Homebrew:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### yt-dlp

Used to download YouTube Shorts.

```bash
brew install yt-dlp
```

### ffmpeg-full

Used to stitch videos and overlay CTA text. The standard `ffmpeg` formula **does not work** — it lacks `libfreetype` (required for the `drawtext` filter). You must install `ffmpeg-full`:

```bash
brew tap homebrew-ffmpeg/ffmpeg
brew install homebrew-ffmpeg/ffmpeg/ffmpeg --with-freetype
```

Or via the `ffmpeg-full` cask if available on your system:

```bash
brew install ffmpeg-full
```

After installation, verify the binary exists at `/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg` and supports `drawtext`:

```bash
/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg -filters 2>&1 | grep drawtext
```

### ffprobe

Bundled with `ffmpeg-full` — no separate install needed.

## External services

### PostBridge

Used to schedule YouTube posts. The app prompts for your PostBridge API token (`pb_live_…`) in the UI — no environment variable needed. Obtain a token at [post-bridge.com](https://post-bridge.com).

## Verify everything is installed

```bash
which yt-dlp && echo "yt-dlp OK"
which ffprobe && echo "ffprobe OK"
/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg -filters 2>&1 | grep -q drawtext && echo "ffmpeg-full OK"
```

## Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).
