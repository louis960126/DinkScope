# DinkScope｜Windows x64 封裝與散布

## 交付檔的用途

本頁列出 DinkScope 1.19.0 內測版的預期建置產物。Android 與 iOS 專案建置號為 24，Windows 的 MSIX 版本依封裝腳本使用 `1.19.0.0`。

| 產物 | 用途與限制 |
| --- | --- |
| `release/win-unpacked/DinkScope.exe` | 可在原目錄測試。須連同相鄰 DLL、locales、resources 與授權檔使用。 |
| `release/DinkScope-1.19.0-windows-x64.zip` | 免安裝測試版。完整解壓縮後，從解壓縮資料夾執行 `DinkScope.exe`。 |
| `release/DinkScope Setup 1.19.0.exe` | NSIS 安裝程式。對外發行前另處理 Authenticode 簽章、來源檔下載與安裝驗收，見[傳統 EXE 上架說明](store.md)。 |
| `release/store/DinkScope-1.19.0.0-x64-preview.msix` | 用於檢查 Windows 封裝結構、圖示、內容與區塊雜湊。採本機測試識別碼，未簽章，不能直接安裝或送審。 |
| `release/store/DinkScope-1.19.0.0-x64-store.msix` | 僅在提供正式商店識別資料後建立。仍須經 Partner Center 核對、驗收及認證。 |
| `release/store/FFmpeg-Electron-45.8.2-source.zip` | FFmpeg 原始碼、補丁、建置設定、原文授權及完整性資訊，與相符的 Windows 執行檔一起散布。 |

選擇 Microsoft Store 的 MSIX 路線時，由商店在送審程序中簽署封裝。若從網站自行散布 MSIX，需要有效簽章與信任鏈。MSI／EXE 採不同的簽章與發行流程。詳見 [Microsoft Store 簽章說明](https://learn.microsoft.com/en-us/windows/apps/publish/faq/get-started-with-the-microsoft-store)及 [MSIX 簽署指南](https://learn.microsoft.com/en-us/windows/msix/package/sign-msix-package-guide)。

## 從原始碼建置

在專案根目錄使用 Windows x64、PowerShell 7.4 以上、Node.js、npm、Git、Windows 內建的 tar.exe 和 curl.exe。下列程序不安裝憑證、不修改系統信任設定，也不會提交任何套件。首次取得相依套件、Electron 二進位檔、上游程式碼與 NSIS 工具時需要網路。

```powershell
npm ci
node node_modules/electron/install.js
pwsh -NoProfile -File scripts/windows-store.sources.ps1 -Fetch
npm run windows
node tests/windows.mjs
pwsh -NoProfile -File scripts/windows-store.ps1 -Preview
```

既有 `release/win-unpacked`、相符的 FFmpeg ZIP 及其校驗檔、npm 依賴和 `art/windows` 圖示已備妥時，單獨執行最後一行即可離線建立預覽包。若需重建原始碼 ZIP，已快取三份上游檔案後可省略 `-Fetch`。更換商標時，以 `node scripts/windows-store.assets.mjs` 從 `public/mark.svg` 重建六張 PNG，再核對顯示效果。建立 MSIX 不會修改 NSIS 安裝程式。

`tests/windows.mjs` 會以隔離的測試資料目錄啟動封裝後的桌面程式。測試涵蓋四類球種、左右手、「四拍跟練」、「用練習影片比對」入口和自拍鏡像設定。透過本機協定讀取並解碼隨附的台灣華語口令，不開啟相機或喇叭。若有 `.work/form/fixtures/black.mp4` 測試片，另執行正手下手發球比對與手腕圖定位。原有單段影片分析使用 `.work/pickleball.webm` 或 `DINKSCOPE_FIXTURE`。缺片時會略過對應影片測試。此測試不涵蓋 MSIX 安裝後的檔案虛擬化及更新行為。

### 1.19.0 動作練習驗收

離線啟動桌面程式，先看[動作練習](live-coach.md)的四格示範。依序試正手抽球、單手反手抽球、正手下手發球（球不落地就打）和正反手丁克。切換左右手，核對教練分解圖與俯視示意的持拍方向，放大視窗後也應看得到完整揮拍範圍。

拒絕相機和麥克風後，操作「耳機試音」與「台灣華語 · 試聽教練口令」，用喇叭及耳機各試一次。調整「教練音量」應只改變口令音量。試播「四拍跟練」的中文、數字與關閉口令，一組 5 次空揮、共 30 秒。最小化時練習語音應停止，還原視窗後不自行重啟。

從「動作練習 → 用練習影片比對」匯入正面練習影片。測試選人、取消與改選。找一拍沒有修正提示的完整揮拍，按「選這拍做對照」。留在「動作練習」匯入同球種另一段影片，核對手腕路徑和肩髖對照。換球種不得套用，按「清除對照」或離開「動作練習」後清除。

比對完成後核對每拍的手腕路徑和肩髖轉動。正手抽球拉拍時沒拿拍的肩膀靠前，單手反手則是拿拍的肩膀靠前。直線丁克可以微轉。發球轉動較小不應因此判為需修正。若肩髖資訊不足，確認「轉身未判讀」不會影響可用的手腕比對。若同一拍有多個調整重點，統計只計第一項。

練習影片選取 1 至 30 秒，測試左右方向鍵逐點定位及單拍慢放。若出現肩髖定位按鈕，確認可跳回拉拍或送拍時的畫面。選片不需相機或麥克風。按「加入訓練計畫」後，確認練習項目只含建議文字和一般項目資料，未保存影片、手腕路徑或肩髖量測值。

相機權限另用「拍攝指南」驗收。只有啟用構圖檢查時才需要相機預覽。確認提示預設取消，選「允許這一次」後才開始。確認無收音或錄影，停止檢查和最小化時停用鏡頭。

### 1.3.0 發球快掃驗收

離線啟動封裝後的程式，在「整場比賽分析」匯入從開局起、兩條底線都入鏡的本機影片。選單打或雙打後按「快速找發球」。在「發球候選」回看原片，略過重播、補記漏球，核對換邊及雙打發球員。從開局連續拍攝且沒有漏球時，勾選顯示勝方建議，匯入後逐球確認勝方才計分。保留一球待核對，確認「比賽計分」在該球暫停，且已確認的紀錄不會被候選覆蓋。

### 封裝驗證

1. `scripts/windows-store.ps1` 比對產品版號、Electron 執行環境、FFmpeg DLL、原始碼 ZIP 及其雜湊，並讀取 ASAR 的入口和推論資產。只映射執行所需的檔案，排除 NSIS 的 `elevate.exe`。
2. `scripts/windows-store.cs` 呼叫 Windows 內建的 [AppxPackaging 寫入介面](https://learn.microsoft.com/en-us/windows/desktop/api/appxpackaging/nf-appxpackaging-iappxfactory-createpackagewriter)和讀取介面。先由系統讀取 manifest，再建立 MSIX，重新開啟封裝及各個 payload。此流程不需安裝完整 Windows SDK。
3. 重新讀取封裝內的 `AppxBlockMap.xml`，逐個比對 64 KiB 區塊的 SHA-256，再按檔案比對與來源的一致性，並驗證封裝內的識別資料。結果存於 `release/store`，附 manifest 副本與 `.sha256`。每次重新封裝可能因中繼資料而有不同的整包雜湊，請留存實際送審檔與相應校驗檔。
4. 2026 年 12 月 20 日驗收的 1.2.0 預覽包 `DinkScope-1.2.0.0-x64-preview.msix` 通過 Windows 封裝讀取、manifest、80 個內容檔及 6,607 個區塊雜湊檢查。新版請以該版腳本輸出為準。另已驗證正式模式拒用測試識別碼。尚未取得 Partner Center 識別資料，未驗證 Store 模式的實際送件、簽署安裝、更新、移除與認證結果。

## 產生正式商店候選包

先在 Partner Center 保留應用程式名稱，從該產品的身分資訊頁核對下表四項資料。測試包的 `DinkScope.LocalPreview` 只供本機檢查。應用程式識別碼、商店套件名稱與發布者識別資料需分別核對。詳見 [Windows 產品身分](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/package-identity-overview)。

| 腳本參數 | 必填的正式資料 |
| --- | --- |
| `IdentityName` | Package/Identity/Name |
| `Publisher` | Package/Identity/Publisher，包含 `CN=` 的完整值 |
| `PublisherDisplayName` | Package/Properties/PublisherDisplayName |
| `DisplayName` | 已保留、與產品及繁體中文商店頁一致的顯示名稱 |

下方指令在本機逐項讀取這四項公開資料。請勿輸入帳號密碼或簽章私鑰。

```powershell
$identity = @{
    IdentityName = Read-Host 'Partner Center Package/Identity/Name'
    Publisher = Read-Host 'Partner Center Package/Identity/Publisher'
    PublisherDisplayName = Read-Host 'Partner Center Package/Properties/PublisherDisplayName'
    DisplayName = Read-Host '商店已保留的顯示名稱'
}
./scripts/windows-store.ps1 @identity
```

正式模式還會比對 ASAR 與最近建置的 `dist/` 及 `desktop/main.cjs`，核對 FFmpeg 原始碼通知，並拒絕覆寫既有同版候選包。產品版本來自 package.json，轉成四段式版本，最後一段固定為 0。調整版本後須重建 Windows 程式，並確認升版高於已發布版本。詳見 [Microsoft Store 套件及版本規則](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/package-version-numbering?pivots=store-installer-msix)。

目前宣告 Windows.Desktop x64、繁體中文、最低版本 10.0.19041.0，`MaxVersionTested` 欄位使用 10.0.26100.0。這是 manifest 設定，尚需對應的作業系統測試紀錄。Electron 以傳統桌面程式啟動，宣告 `runFullTrust`。此權限應在送審時說明桌面程式的用途，見 [Microsoft 能力宣告](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/app-capability-declarations)。建議送審說明如下。

> DinkScope 以 Electron 桌面程式在目前使用者的權限下執行。程式透過系統選檔介面開啟使用者所選的匹克球影片，在裝置上解碼及分析畫面，使用本機儲存空間保存選定紀錄，並依使用者指示匯出報告。此桌面程式需要 runFullTrust 啟動，無需系統管理員權限。

### 送件前檢核

- 以受控測試裝置驗證安裝、標準使用者登入、離線啟動、實際選檔、儲存與刪除、匯出、舊版升級、解除安裝和重新安裝。確認 MSIX 與 NSIS 的資料位置是否各自獨立，避免讓使用者誤認為資料會自動移轉。
- 在使用者沒有系統管理員權限的環境測試，查核應用程式識別碼、開始功能表、工作列分組、明暗主題、高 DPI、鍵盤操作與 125% 至 200% 縮放。實際測試 Store 供應的版本，確認安裝程式未要求額外權限。
- 以最新的 Windows App Certification Kit 與 Partner Center 檢查商店候選包。補齊真實商店名稱、開發者資訊、隱私權及客服網址、年齡問卷、授權與原始碼取得說明。參見 [提交 MSIX 應用程式](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/create-app-submission?pivots=store-installer-msix)。

## FFmpeg 原始碼隨附方式

本專案採用 Electron 45.8.2 官方 Windows x64 執行環境隨附的 `ffmpeg.dll`。目前檔案 SHA-256 為 `267CB4E0F138E1461555F44030EE9A175FDE05638ED9E106CA912BC3E4DE4AD1`。用於 MSIX 的原始碼包放在 `app\FFmpeg-Electron-45.8.2-source.zip`，與應用程式主執行檔同層。請在公開發行頁同時放置可直接取得的相同原始碼 ZIP、校驗值與授權說明，避免使用者必須自行存取受保護的 WindowsApps 目錄。NSIS 亦需在封裝前準備相同 ZIP 並在安裝後確認存在。

- [Electron DEPS](https://raw.githubusercontent.com/electron/electron/v45.8.2/DEPS) 指向 Chromium 156.0.8078.159，[該版 Chromium DEPS](https://raw.githubusercontent.com/chromium/chromium/156.0.8078.159/DEPS) 指定 [Chromium FFmpeg 版本 9db86ce5](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f/)。
- 原始碼腳本依 [Electron 修補順序](https://github.com/electron/electron/blob/v45.8.2/patches/ffmpeg/.patches)套用九份上游補丁，附上實際修補後的完整 FFmpeg 原始碼、修補檔、[建置設定](https://github.com/electron/electron/blob/v45.8.2/build/args/release.gn)、來源與相依版本、README 和 LGPL 2.1 全文。本次核對 ZIP 中變更的六個最終檔案，均與上游補丁所列的 Git 物件識別值相符。
- [一般發行設定](https://github.com/electron/electron/blob/v45.8.2/build/args/all.gn)使用 Chrome 編碼設定。Windows x64 設定檔顯示 LGPL 2.1 或更新版本、CONFIG_GPL 0 和 CONFIG_NONFREE 0。上游二進位檔未經本專案修改，尚未自行重新編譯核對每一個位元。更新 Electron 時應重新確認編碼設定、實際二進位、修補檔和原始碼，並同步更新腳本與授權清單。
- 對外散布前，按 [FFmpeg 官方檢核表](https://ffmpeg.org/legal.html)、[GNU LGPL 2.1](https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html) 和[第三方授權清冊](third-party.md)確認公開下載方式、下載頁及應用程式授權文字、替換共享函式庫與偵錯的權利，並核對目標市場的編碼技術授權。技術封裝檢查不構成法律合規認定。

## 1.0.0 歷史驗收紀錄

下方數字只對應當時檔案。核對新版交付檔時，請使用該版產生的 `release/SHA256SUMS.txt`，另見[驗收紀錄](validation.md)。

2026 年 12 月 20 日在隔離目錄以專案內 7-Zip 檢查 NSIS 外層、內嵌 `app-64.7z` 和 FFmpeg 原始碼 ZIP，三者均通過完整性檢查。以 7z 格式直接讀取安裝檔時，工具提示內嵌檔案後方仍有 390,738 位元組。已從安裝檔開頭偏移 534,299 位元組後讀取 150,831,621 位元組，雜湊與 NSIS 解出的 `app-64.7z` 相符。串流解出的 75 個檔案合計 422,577,553 位元組，包含 `DinkScope.exe`、`resources/app.asar`、`ffmpeg.dll`、FFmpeg 原始碼 ZIP 及其校驗檔，SHA-256 均與 `release/win-unpacked` 對應檔案相同。

另以 Windows 封裝讀取介面重新開啟 MSIX 預覽包，逐一核對 80 個內容檔、`AppxManifest.xml` 與 6,493 個區塊的 SHA-256。各檔與本機來源相符，整包雜湊也與建置紀錄及隨附的 `.sha256` 一致。

檢查前後以 `Get-FileHash` 各計算一次，兩份封裝的 SHA-256 均保持一致。此次未執行安裝程式，安裝、升級及解除安裝仍待實測。

| 本次驗收檔案 | 檔案大小（位元組） | SHA-256 |
| --- | ---: | --- |
| `DinkScope Setup 1.0.0.exe` | 151,756,658 | `11BB221E46838C016E429A351EE397EBB4095A9F674C524E801AB9F371E81B43` |
| `DinkScope-1.0.0.0-x64-preview.msix` | 197,826,249 | `AD017840224FFDA42800EAE40842D6D70633F741DFFA531165F5D57434D7D44D` |
