#!/usr/bin/env bash
set -euo pipefail

# Step 1: Google Colab L4 (Ubuntu + NVIDIA L4 24GB) Environment Bootstrap
echo "[setup] Installing system dependencies: ffmpeg, Noto CJK Chinese fonts, EGL/GL/GBM libs..."
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq \
  ffmpeg \
  fonts-noto-cjk \
  libegl1 \
  libgl1 \
  libgbm1 \
  libnss3 \
  libatk1.0-0 \
  libatk-bridge2.0-0 \
  libcups2 \
  libdrm2 \
  libxkbcommon0 \
  libxcomposite1 \
  libxdamage1 \
  libxfixes3 \
  libxrandr2 \
  libasound2t64 || \
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq \
  ffmpeg \
  fonts-noto-cjk \
  libegl1 \
  libgl1 \
  libgbm1 \
  libnss3 \
  libatk1.0-0 \
  libatk-bridge2.0-0 \
  libcups2 \
  libdrm2 \
  libxkbcommon0 \
  libxcomposite1 \
  libxdamage1 \
  libxfixes3 \
  libxrandr2 \
  libasound2

fc-cache -fv >/dev/null 2>&1 || true

# Ensure Node.js >= 20
NODE_MAJOR=$(node -v 2>/dev/null | sed 's/v//' | cut -d. -f1 || echo 0)
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "[setup] Installing Node.js 20 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y -qq nodejs
fi
echo "[setup] Node: $(node -v) | npm: $(npm -v)"

# Install Python GPU Whisper & optional edge-tts
echo "[setup] Installing faster-whisper (CUDA float16) and edge-tts..."
pip install -q faster-whisper edge-tts

# Install npm deps + Playwright Chromium
echo "[setup] Installing npm packages & Playwright Chromium..."
npm install --no-audit --no-fund
npx playwright install chromium

echo "[setup] Checking NVIDIA L4 GPU & FFmpeg NVENC..."
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader || true
ffmpeg -hide_banner -encoders 2>/dev/null | grep -E "h264_nvenc|libx264" || true
echo "[setup] Colab L4 environment ready!"

# Register NVIDIA EGL ICD so headless Chromium uses the GPU (not SwiftShader)
if [ -e /usr/lib64-nvidia/libEGL_nvidia.so.0 ]; then
  mkdir -p /usr/share/glvnd/egl_vendor.d
  echo '{"file_format_version":"1.0.0","ICD":{"library_path":"/usr/lib64-nvidia/libEGL_nvidia.so.0"}}' > /usr/share/glvnd/egl_vendor.d/10_nvidia.json
  echo /usr/lib64-nvidia > /etc/ld.so.conf.d/zz-nvidia.conf
  ldconfig 2>/dev/null || true
fi
