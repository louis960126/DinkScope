# DinkScope 的程式、模型及素材

專案自行撰寫的程式碼與說明文件採用 [MIT 授權](LICENSE)。第三方套件、預訓練模型和影音素材各有來源，請保留對應的授權及標示。

| 項目 | 來源與說明 |
| --- | --- |
| 網頁及原生相依套件 | [授權清單與全文](public/notices.txt)及[散布檢核](docs/third-party.md)。Android 的 Gradle Wrapper 保留上游授權。 |
| MediaPipe 模型 | `models/pose_landmarker_lite.task` 與 `models/efficientdet_lite0.tflite` 由 Google 提供。檔案未修改。[下載位置、雜湊及授權說明](docs/third-party.md)列於模型段落。 |
| DS-Ball-1 | `src/ballWeights.json` 是球位提示模型。[資料來源與歸屬](models/ball-notice.txt)及[訓練說明](docs/ball-model.md)隨附，未包含原始比賽影片。 |
| 圖像與聲音 | `art/`、品牌圖示、`src/coachArt/`、`public/coach/`、`src/beatAudio/` 及範例畫面隨專案供建置與操作使用。[示範圖參考](docs/coach-footage.md)及[合成語音說明](docs/third-party.md)記載其來源。程式的 MIT 授權不涵蓋上述素材或品牌使用權。 |

若要另外發行 App，請確認素材與平台相依套件的使用條件，並使用自己的套件識別碼、簽章及發布者資料。Windows 安裝程式另涉及 Electron 內含的 FFmpeg，詳見 [Windows 發行說明](docs/windows.md)。
