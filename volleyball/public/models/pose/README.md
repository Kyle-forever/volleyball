# 本地姿态识别素材

这些文件由站点静态托管，供「本地动作复盘」在浏览器中加载，不会上传用户视频。

- `pose_landmarker_lite.task`：MediaPipe Pose Landmarker Lite 模型
  - 来源：<https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task>
- `vision_wasm_internal.js`、`vision_wasm_internal.wasm`：`@mediapipe/tasks-vision` 1.4.0 的 WASM 运行时
  - 来源：npm 包 `@mediapipe/tasks-vision@1.4.0` 的 `wasm/` 目录
- 许可：MediaPipe 使用 Apache License 2.0；同目录的 `LICENSE` 与 `NOTICE` 来自对应 npm 包。

使用方式：`src/services/poseAnalyzer.ts` 通过 `FilesetResolver.forVisionTasks` 和
`PoseLandmarker.createFromOptions` 加载本目录中的运行时与模型，在 `<video>` 上按 10 fps 抽样识别关键点。
