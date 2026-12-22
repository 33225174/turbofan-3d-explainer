# 涡扇喷气发动机是怎么产生推力的 — 3D 剖面科普短视频

[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/33225174/turbofan-3d-explainer/blob/main/colab_l4_render.ipynb)

**9:16 竖屏（1080×1920） · 60fps · ~62 秒（3,720 帧） · Vite + Three.js + Playwright + FFmpeg · Google Colab L4 云端渲染**

## 核心结构与技术特点
- **确定性时间轴**：所有双转子同轴转速、短舱/核心机剖切进度、燃烧室火焰着色器、1,600 束冷热气流粒子、一镜到底镜头、3D 引导线标注及动态中文字幕全部由 `window.seekTo(seconds)` 确定性驱动。
- **科学准确的高涵道比涡扇模型**：
  - 前端 22 片宽弦钛合金大风扇与旋转螺旋整流罩，将 ~80% 冷空气推入宽阔外涵道、~20% 送入中央核心机
  - 3 级低压增压 + 6 级逐级收窄的高压轴流压气机（气流由青蓝压缩升温至琥珀金）
  - 16 喷嘴多孔环形燃烧室（持续橙红火焰）
  - 2 级高压涡轮 + 4 级低压涡轮，通过**同轴双转子主轴**将扭矩传回前方驱动压气机与大风扇
  - 12 瓣锯齿状（Chevron）核心尾喷口与外圈冷气流汇合产生总推力
- **零磁盘爆炸流式渲染**：`render.js` 在 Colab L4 无头 Chromium（EGL GPU 加速）中逐帧抓取并通过 `stdin` 管道直接流式编码至 FFmpeg（优先 `h264_nvenc`，自动回退 `libx264`）。

## Google Colab L4 一键渲染步骤
1. 点击上方 **Open In Colab** 按钮打开 [`colab_l4_render.ipynb`](colab_l4_render.ipynb)，在 Colab 右上角切换运行时为 **L4 GPU**。
2. 按顺序运行 Cell：
   - **步骤 1**：自动克隆到高速本地盘 `/content/explanation-video/turbofan-jet-engine/` 并安装 `ffmpeg`、`fonts-noto-cjk`、EGL 库、Playwright Chromium、`faster-whisper`。
   - **步骤 3**：使用 L4 GPU `faster-whisper` 重新校准 `src/timeline.json`（也可直接使用仓库内置的精确逐词时间轴）。
   - **步骤 5（可选）**：在 Colab 中启动交互预览核对（按 `H` 显隐 HUD）。
   - **步骤 6A**：运行 `node render.js --smoke` 进行 10 帧冒烟基准测试，确认 NVIDIA L4 WebGL 硬件渲染与中文字体正常。
   - **步骤 6B**：运行 `node render.js` 输出 `final_3d_explainer.mp4`，并自动备份成片和源码包到 Google Drive。
