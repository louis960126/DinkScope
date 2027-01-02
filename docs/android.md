# DinkScope Android 安裝與建置

## 在手機安裝試用版

1. 用 Android 7.0 以上的手機開啟 [GitHub 發布頁](https://github.com/louis960126/DinkScope/releases/tag/v1.19.0)，點選「下載 Android 試用版 APK」。
2. 開啟下載的 `DinkScope-1.19.0-android.apk`，依系統提示安裝。這個檔案已使用測試簽章，無需連接電腦或自行簽章。
3. 開啟 DinkScope，依照[第一次使用](../README.md#第一次使用)匯入比賽影片或開始四拍跟練。

若手機已有舊版，請先[備份資料](backup.md)。不同簽章的版本可能無法直接覆蓋安裝。

## 在 Windows 從原始碼建置

以下步驟供開發與測試使用。DinkScope 1.19.0 的 `versionCode` 為 24。

1. 安裝 PowerShell 7.4 以上、Node.js 24 以上、npm 和 JDK 21。
2. 使用 [Android 開發工具](https://developer.android.com/studio)安裝 Android SDK Platform 36、Build Tools 36.0.0 和 Platform Tools。
3. 將 `JAVA_HOME` 設為 JDK 目錄，`ANDROID_HOME` 設為 Android SDK 目錄。專案附有 Gradle Wrapper，首次建置需連網下載相依套件。

在專案根目錄開啟 PowerShell，執行以下指令。

```powershell
npm.cmd ci
npm.cmd test
./scripts/android.ps1
```

腳本準備離線模型、編譯 TypeScript、同步 Android、建置測試 APK 和 Release AAB、跑 Lint 與 JVM 測試、檢查 APK 簽章、目標版本和網路權限。交付腳本會重新執行 Gradle 任務以避免沿用過期 DEX，亦產生裝置測試 APK。已下載相依後可加 `-Offline`。只有剛執行過 `npm run build` 或 `npm run mobile` 才使用 `-SkipWeb`。中文路徑會切換 Gradle 程序的編碼相容選項並以相對路徑執行 aapt。若工具鏈不支援當地主機的字集，請用純英文建置目錄。

| 產物 | 驗收範圍 |
| --- | --- |
| `release/android/DinkScope-1.19.0-test.apk` | Debug 憑證簽署，供測試機安裝。僅限測試，勿當正式更新管道。 |
| `release/android/DinkScope-1.19.0-unsigned.aab` | 未簽章的發行結構，無法直接安裝或送審。 |
| `release/android/apk-info.txt` 與 `lint.txt` | 核對本次套件的版本、權限與檢查結果。 |
| `release/android/SHA256.txt` | 該次 APK 和 AAB 的 SHA-256。重建後需使用新清單。 |

## 原生測試

以下指令使用上一步建置的 `-test.apk`。請選用獨立的模擬器，或在測試手機上啟用 USB 偵錯。確認裝置序號後，將 `ANDROID_SERIAL` 設為該序號。

```powershell
if (!$env:ANDROID_SERIAL) { throw 'Select one test device' }
$adb = Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe'
& $adb -s $env:ANDROID_SERIAL install -r release/android/DinkScope-1.19.0-test.apk
Push-Location android
try {
  ./gradlew.bat :app:assembleDebugAndroidTest "-Pandroid.overridePathCheck=true" "-Dorg.gradle.jvmargs=-Xmx1536m -Dfile.encoding=COMPAT"
} finally { Pop-Location }
& $adb -s $env:ANDROID_SERIAL install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
& $adb -s $env:ANDROID_SERIAL shell am instrument -w app.dinkscope.coach.test/androidx.test.runner.AndroidJUnitRunner
```

[原生測試](../android/app/src/androidTest/java/app/dinkscope/coach/PackageTest.java)檢查套件名稱、網際網路權限被拒絕、姿態與人物模型及教練口令音檔可讀。JVM 部分有兩項[離線設定測試](../android/app/src/test/java/app/dinkscope/coach/OfflineTest.java)和三項[匯出檔測試](../android/app/src/test/java/app/dinkscope/coach/ExportFilesTest.java)。實際選片、離線推論、儲存及強制停止後的結果見[驗收記錄](validation.md)。

### 1.19.0 動作練習驗收

拒絕相機與麥克風後，斷網開啟[動作練習](live-coach.md)。示範、四拍跟練、試音及影片比對都應可用。

1. 逐步播放正手抽球、單手反手抽球、正手下手發球（球不落地就打）和正反手丁克示範。切換持拍手，核對教練分解圖和俯視示意的方向。教練面向你時，右手在畫面左側。拉拍時正手讓沒拿拍的肩膀靠前，反手則讓拿拍的肩膀靠前。
2. 按「耳機試音」，展開「台灣華語 · 試聽教練口令」，切換球種、調整「教練音量」。試用「四拍跟練」的中文、數字與關閉口令。每 6 秒空揮一次，一組 5 次共 30 秒。核對亮格與口令同步，畫面次數只隨播放進度更新。
3. 選「用練習影片比對」。從單人正面影片選取 1 秒及 30 秒片段。另測自拍鏡像、點選目標、取消選人、換人、取消比對與換片。有完整揮拍時試單拍慢放，拖動手腕路徑滑桿。若有肩髖定位按鈕，核對是否跳到原片相應畫面。
4. 逐拍核對手腕和肩髖結果。抽球要測轉身方向相反、只有肩膀明顯轉動等情形，直線丁克只需小幅輕推。發球轉動較小也不應因此列為需修正。若手腕可比對但肩髖方向不清，應顯示「轉身未判讀」，保留手腕結果。每拍只統計第一項修正。
5. 核對 `public/coach` 的台灣華語口令及 `src/beatAudio` 的 10 段短口令。用 `node scripts/verify-packages.mjs` 檢查封裝，另在手機用喇叭和耳機驗收聲音。「教練音量」不應改變系統音量。切換 App 或鎖定螢幕後練習聲音應停止，返回後不得自行重啟。
6. 另開「拍攝指南 → 開啟即時構圖檢查」。按「啟用相機檢查」才要求相機，拒絕麥克風後仍可預覽。確認關閉或切到背景時鏡頭停止，無錄影或收音。
7. 找一拍沒有修正提示的完整揮拍，按「選這拍做對照」。留在「動作練習」，選另一段同球種影片，核對兩拍的手腕路徑與可辨識的肩髖轉向，固定參考與原判讀不變。換球種不得套用，離開後清除。按「加入訓練計畫」只保存練習文字和一般項目資料，紀錄庫與備份不應新增練習影片、座標或肩髖量測值。

### 1.3.0 發球快掃驗收

Android 16 模擬器已檢查測試版覆蓋安裝後保留練習簿，換搭檔後未判明的 3 筆降至 0 筆。另以 59 秒雙打 H.264 影片得到 2 筆候選。見[測試結果](serve-test.md)和[手機畫面](serve-audit/android-quick.png)。實體手機與長片仍需驗證。

在飛航模式下匯入本機完整比賽，確認兩條底線都入鏡。選單打或雙打後按「快速找發球」，回看離線產生的發球候選。從開局起且無漏球的影片可勾選「影片從開局開始且沒有漏球，顯示勝方建議」。檢查切換背景後能否繼續核對，並測試補記漏球、排除重播與修正換邊。匯入清單後須在「比賽計分」逐球確認勝方才計分。儲存後重開，檢查未確認的回合是否仍標為待核對。

## 備份、文字報告與精華影片

「另存檔案」由 [FileExportPlugin](../android/app/src/main/java/app/dinkscope/coach/FileExportPlugin.java) 呼叫[系統建立文件選擇器](https://developer.android.com/training/data-storage/shared/documents-files)，要求本機位置。請挑選新檔名與有空間的資料夾。匯出只接受本程式私有快取內的 JSON、TXT 或精華影片特定檔名。背景工作會檢查來源與目的地並分批複製，成功、取消及錯誤分別回報。寫入失敗可能留下空檔或不完整檔案，請檢查並重新匯出。取消分享與刪除本機球員都不會收回已另存的副本。

## 送審前

- 目前套件名暫定 `app.dinkscope.coach`、versionName 1.19.0、versionCode 24。最低 API 24，目標與編譯 API 36。較舊裝置仍需確認 WebView、WASM、WebGL 2 和影片解碼能力。
- 正式發行前固定套件名，在安全的建置環境設定 `DINKSCOPE_KEYSTORE` 絕對路徑、`DINKSCOPE_STORE_PASSWORD`、`DINKSCOPE_KEY_ALIAS`、`DINKSCOPE_KEY_PASSWORD`。不將私鑰、密碼或憑證提交版控。執行 `./scripts/android.ps1 -Signed` 產生 `-upload.aab`，腳本會以 jarsigner 檢查。此路徑未使用真實金鑰執行。
- 先匯出測試紀錄。正式簽章可能與除錯憑證不同，不能假設能直接覆蓋測試版。JSON 不含原片。請核對 [Play App Signing](https://developer.android.com/studio/publish/app-signing)、[目標 SDK 政策](https://developer.android.com/google/play/requirements/target-sdk)、帳號測試要求和[送審清單](store.md)。
- 1.1.0 新增選用的相機與語音註記權限。測試首次拒絕、取消、切換背景與再次開啟。拒絕後仍應允許從檔案匯入。Android APK 維持無 INTERNET 權限。
- 在 Play 內部測試發行管道驗收下載、安裝、更新、相機、影片選取、分享、刪除及連線，再交由發布者送審。
