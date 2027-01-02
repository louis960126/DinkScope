# DinkScope ｜ 匹克球影片分析

**[⬇ 下載 Android 試用版 APK（28.9 MB）](https://github.com/louis960126/DinkScope/releases/download/v1.19.0/DinkScope-1.19.0-android.apk)**　·　[安裝說明與檔案校驗](https://github.com/louis960126/DinkScope/releases/tag/v1.19.0)

**Android 7.0 以上**可直接用手機下載。開啟 `DinkScope-1.19.0-android.apk`，依系統提示安裝即可。這是已用測試憑證簽署的公開試用版，安裝時不需要電腦或開發工具。更新前建議先[備份資料](docs/backup.md)。

**匯入一段比賽，從發球、落地到接發逐拍回看。** DinkScope 在裝置上追蹤球員和球路，提供繁體中文操作介面、台灣華語四拍跟練，以及練習影片的手腕與肩髖動作比對。

DinkScope is a local-first pickleball video analysis app for reviewing rallies, player positioning and stroke mechanics. The interface is in Traditional Chinese. Practice cues are in Taiwanese Mandarin.

<p align="center">
  <img src="docs/sample-court.png" height="340" alt="雙打球場落點及站位" />
  <img src="docs/sample-players.png" height="340" alt="分別查看球員的回擊和站位" />
  <img src="docs/practice-screen.png" height="340" alt="正手示範與四拍口令設定" />
</p>

## 第一次使用

- **回看比賽**　進入「整場比賽分析」，匯入自己的影片，先試一個完整回合。選單打或雙打，核對場線和球員編號。單打可從「比賽時間軸 → 擊球 → 接發候選」依序回看發球、落地和接發。[操作說明](docs/match.md)
- **練習揮拍**　進入「動作練習」，選球種和持拍手。正手可以切換開放式與跨步式。跟著「拉拍、擊球、送拍、回位」練習，也能改用數字或關閉口令。要檢查自己的動作，選「用練習影片比對」。[示範及練習方式](docs/live-coach.md)
- **看懂分析**　斜後方拍攝請保留場線，畫面只有半邊或遮擋嚴重時可能漏判。球路、觸球時機及分項評估供回看參考。計分或判線前請核對原片。[拍攝指南](docs/filming.md) · [評估方法](docs/match-skill.md)

目前版本為 **1.19.0**。即時相機帶練已暫停，四拍按固定節奏播放。影片在本機處理，執行分析及播放口令都不需雲端 API 金鑰。[隱私說明](docs/privacy.md) · [備份與換機](docs/backup.md)

## 各平台

| 平台 | 如何使用 | 開發文件 |
| --- | --- | --- |
| Android | [下載 1.19.0 公開試用版](https://github.com/louis960126/DinkScope/releases/tag/v1.19.0)，適用於 Android 7.0 以上 | [自行建置與測試](docs/android.md) |
| 瀏覽器 | 從原始碼啟動網頁版，在 Chrome 或 Edge 開啟 | [在電腦執行](#在電腦執行) |
| iPhone / iPad | 目前提供原始碼，尚未完成模擬器與實機驗證 | [用 Mac 和 Xcode 建置](docs/ios.md) |
| Windows | 目前提供原始碼，可自行封裝桌面版 | [Windows x64 封裝](docs/windows.md) |

## 在電腦執行

以下步驟供自行執行網頁版或參與開發的人使用。請先安裝 Node.js 24 或更新版本及 npm。下載並解壓縮原始碼，或用 Git 複製專案後，在含有 `package.json` 的資料夾執行以下指令。首次安裝套件需要網路。

```sh
npm ci
npm run dev
```

開啟終端機顯示的本機網址。要驗證測試和支援離線快取的正式網頁，請執行以下指令。

```sh
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

使用 Chrome 或 Edge 完整載入一次後即可測試離線操作。網頁建置輸出在 `dist/`，部署時請使用 HTTPS。只開發網頁或手機版時，可在安裝前設定環境變數 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`。

自行開發手機版時，執行 `npm run mobile` 可建置網頁並同步 Android 與 iOS 專案。簽章與裝置測試步驟請見上方各平台的開發文件。

## 專案導覽

| 位置 | 內容 |
| --- | --- |
| [src](src) | React 介面、[球路追蹤](src/matchBall.ts)、[球員追蹤](src/matchPlayers.ts)、[接發判讀](src/matchReturns.ts)及[動作比對](src/strokeReference.ts) |
| [models](models) | 離線姿態和物件偵測模型。建置時會核對檔案雜湊 |
| [tests](tests) | 單元測試與瀏覽器操作測試。部分影片驗證另需自備素材 |
| [docs](docs) | 使用方式、演算法、限制及歷次驗證紀錄 |

歡迎透過 Issues 或 Pull Requests 回報問題。請附平台、版本、拍攝角度、重現步驟與預期結果。涉及球員的原片請先取得同意，並移除不必要的個人資料。

## 授權

自有程式碼和說明文件採用 [MIT 授權](LICENSE)。第三方程式、模型、品牌、圖像與語音請見 [NOTICE.md](NOTICE.md) 及[第三方聲明](public/notices.txt)。原始碼不含私人影片、簽章金鑰或安裝檔。Android 試用版 APK 另放在 [GitHub Releases](https://github.com/louis960126/DinkScope/releases/tag/v1.19.0)。
