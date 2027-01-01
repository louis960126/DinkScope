# DinkScope｜第三方程式、模型與散布檢核

查核日期為 2026 年 12 月 20 日。原有封裝抽查對象為 1.0.0 候選版，另補入 1.1.0 的整場比賽及即時構圖模型。依據包括 `package-lock.json`、實際安裝套件的授權文件、行動版建置設定、Android release 相依項目報告、Windows 解包目錄與下列上游文件。這是供發行人員核對的清冊，使用者仍需能取得實際版本的完整授權文字和必要聲明。

**對外散布前優先核對三件事。** 保留模型及程式各自的來源與聲明。確認行動版原生依賴也在授權清單內。另為 Windows 隨附的 FFmpeg 核對版本、編譯選項和對應原始碼的提供方式。文末附有逐包檢查方式。

## 一、姿態與物件偵測模型和 Web SDK

### 1.19.0 內測版（建置號 24）動作練習與台灣華語提示

「動作練習 → 用練習影片比對」使用下方列出的 Pose Landmarker Lite 估計單人姿態。四拍跟練和試音不開啟鏡頭。[動作拆解](../src/StrokeGuide.tsx)中的台灣成年女教練為虛構人物，參考[教學與練習影片](coach-footage.md)的姿勢，以 AI 重繪成正面四格示意。教練圖像隨程式離線使用，無需將使用者影片送到 GPT。俯視示意由程式繪製。動作說明參考 USA Pickleball 的[基本技巧](https://usapickleball.org/pickleball-skills/level-one/pickleball-basic-terms/)與[發球教學](https://usapickleball.org/pickleball-skills/level-four/how-to-get-max-power-on-pickleball-serve/)。四類練習為正手抽球、單手反手抽球、正手下手發球和丁克球，正手抽球有開放式和跨步式，丁克球可選正手或單手反手。跨步式採用本專案提供的四格原圖，未加入新的人物影片。

[手腕比對區間](../src/strokeReference.ts)和[肩髖轉向判讀](../src/torsoTurn.ts)由本專案設計，未經官方認證。肩髖轉向依單鏡頭姿態資料估計，不提供精確角度或發力先後判斷。這些練習提示不判斷觸球、違例或得分。

[練習影片比對](../src/clipCoach.ts)沿用本機姿態模型與同一套球種規則。[手腕路徑圖](../src/WristPath.tsx)和[肩髖俯視圖](../src/TurnComparison.tsx)依使用者的姿態取樣繪製，不包含第三方示範影片。對照拍只在同一次「動作練習」中用於同球種比對，離開「動作練習」即清除。使用者按「加入訓練計畫」才會另存[練習文字](../src/formPractice.ts)。測試片與授權資料請和發行包分開核對。

從 1.11.0 起，台灣華語口令由 [Google Gemini 3.8 Flash-Lite TTS](https://ai.google.dev/gemini-api/docs/speech-generation) 的 Leda 聲音預先合成。僅在製作時送出教學短句與語音設定，播放時不呼叫語音服務。1.16.0 沿用同一個聲音，另製作 10 段台灣華語短口令，存放在 `src/beatAudio/`，供四拍跟練以及耳機帶練使用。舊版曾以 [Qwen3-TTS VoiceDesign](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign) 和 [OpenFormosa BlueMagpie-TTS](https://huggingface.co/OpenFormosa/BlueMagpie-TTS) 製作提示。App 隨附 `public/coach` 的 82 段台灣華語提示音檔，含 1.12.0 加入的 8 段肩髖動作提示，不包含語音合成模型。短句見 [coachCues.ts](../src/coachCues.ts)。發布時核對製作來源、音檔使用範圍與 `notices.txt`，並執行 [跨平台校驗](../scripts/verify-packages.mjs) 檢查每句音檔及離線快取清單。

### Pose Landmarker Lite 模型

- 來源為 Google 發布的 [Pose Landmarker Lite，float16，版本 1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task)。`scripts/assets.mjs` 由 `models/pose_landmarker_lite.task` 原樣複製為 `engine/pose.task`，只改了檔名及放置位置。
- [Google BlazePose GHUM 3D 模型卡](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf)第 1 頁列出 Lite、Full、Heavy，第 2 頁標示 Apache License 2.0。另以 [LiteRT Community 的相同封裝檔說明](https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite)核對檔案大小、SHA-256 和授權標示。後者僅為交叉比對。
- 本機實際封裝內有兩個 TFLite 檔，未附獨立授權文件。[MediaPipe 維護者的說明](https://github.com/google-ai-edge/mediapipe/issues/6306)明確提到 Full 版與 Web SDK，未逐項核准這個 Lite 封裝內的每個檔案。現有依據支持按 Apache-2.0 保留模型聲明，對精確版本或個別子模型有額外授權保證需求時，應向發布者核實。

| 本機核對項目 | 位元組 | SHA-256 |
| --- | ---: | --- |
| pose_landmarker_lite.task | 5,777,746 | `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` |
| pose_detector.tflite | 2,959,078 | `46837eb883e6ec75b52c5f5ff6a9b78bd35e66c13f95e8c3566c582d146cb1d9` |
| pose_landmarks_detector.tflite | 2,818,390 | `ad6cfd3c903eb31a4ee788b809e45ecf9fa69923b69b9f3f2d9ae616ff433e58` |

**用途界線。** 模型卡將多人、頭部在畫面外、距離過遠、需要精確深度、監控或身分識別列在預期用途以外。這些是能力與用途限制。應以單人全身拍攝為主，保留重拍及不輸出量測的選項。[多人追蹤](people.md)是本專案試驗性功能，使用多個姿態候選協助人工選取一位球員。沒有以模型卡的單人表現保證此情境，禁止將片內編號當作身分證明。詳見[量測說明](metrics.md)。

### EfficientDet-Lite0 人物框模型

- 1.1.0 新增 Google 發布的 [EfficientDet-Lite0，float16，版本 1](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite)。[LiteRT Community 模型卡](https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0)將此模型系列標示為 Apache-2.0，列有 float16 版本與 COCO 類別。[MediaPipe Object Detector 文件](https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector)說明一般物件偵測用途。建置腳本將模型名稱、來源及授權標示加入 `notices.txt`。
- [建置腳本](../scripts/assets.mjs)校驗 `models/efficientdet_lite0.tflite` 後，原樣複製至 `public/engine/person.task`。本次比對來源、該副本及 `dist/engine/person.task` 均為 7,254,339 位元組，SHA-256 均為 `4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993`。封裝後仍需核對各平台正式成品。
- [整場偵測程式](../src/matchPose.ts)只選用 `person` 類別，在候選框附近分別執行單人姿態推論。[球員追蹤和拍面候選](match-players.md)、[球路與速度](match-ball.md)及[影片估級](match-skill.md)各有另外的判讀程序。人物框無法驗證真實身分。遮擋、遠景和多人交錯會造成漏檢或編號錯置。[即時構圖](camera-guide.md)亦共用這兩個本機模型。

### MediaPipe Tasks Vision 1.5.0

本專案使用 `@mediapipe/tasks-vision` 的 Web 套件，包括 JavaScript、WebAssembly 載入程式與 `vision_wasm_internal.wasm`。Android、iOS 的應用容器也使用此 Web API。檔案依據為該 npm 版本的 `package.json`、`LICENSE`、`NOTICE` 及 [MediaPipe 上游授權](https://raw.githubusercontent.com/google-ai-edge/mediapipe/master/LICENSE)。

1. 依 [Apache License 2.0 第 4 節](https://www.apache.org/licenses/LICENSE-2.0)附上授權全文，保留適用的著作權及歸屬聲明，若修改檔案須明示。不能只放一個 Apache-2.0 連結。保留套件完整 LICENSE 及 NOTICE，內含多個第三方函式庫的條款。不得將產品描述為由 Google 認證。
2. 此版本 NOTICE 含 Eigen 3.3.90，附有 MPL 2.0 及 [Eigen 原始碼入口](https://eigen.googlesource.com/mirror/)。依 [Mozilla MPL 2.0 第 3 節](https://www.mozilla.org/en-US/MPL/2.0/)及[官方 FAQ 第 7、8 題](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)，確認收件人可得知如何取得適用原始碼，且所指版本可取得。若自行修改或重建，另保存相應版本及修改檔案的散布資料。
3. 來源碼授權、服務條款和資料揭露分開處理。請同時檢查 [MediaPipe 條款](https://developers.google.com/edge/mediapipe/legal/tos)與[任務隱私說明](https://developers.google.com/edge/mediapipe/solutions/privacy)。影片推論在裝置上執行，SDK 另含使用與效能統計功能。

### 統計請求的實際查核點

以 Chrome 159 隔離頁面執行 `node tests/camera-guide.mjs`，僅輸入合成畫面，沿用 App 的 `index.html` 內容安全政策。模型啟用及關閉期間觀察到 SDK 統計連線嘗試遭瀏覽器政策阻擋。外部要求未抵達額外設置的網路攔截器。仍須在各平台成品查核，測試結果不涵蓋原生程式庫或不同版本 SDK。

本機套件的 `vision_bundle.mjs` 含送往 `odml.pa.googleapis.com/v1/log` 的 POST 程式，以及定時約 60 秒與關閉時嘗試送出佇列的邏輯。較早的 GitHub 討論曾描述當時 Web SDK 未含這項功能，不能據此推定 1.5.0 也沒有。這是靜態程式碼證據，無法據此斷言實際資料已送達。

`src/inference.ts` 指定本機模型與 WASM 路徑。`index.html` 的 `connect-src 'self' blob:` 依[內容安全政策規格說明](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src)會限制頁面 JavaScript 的 fetch 等操作。仍須在各平台正式成品驗證攔截結果及原生層行為，核對必要的告知和同意。實測項目見[隱私政策草稿的內部附錄](privacy.md)。

## 二、直接及間接使用的 JavaScript 元件

| 套件與版本 | 用途 | 授權與應保留項目 |
| --- | --- | --- |
| [React](https://github.com/react/react/blob/main/LICENSE) 19.3.1、react-dom 19.3.1、scheduler 0.28.0 | 使用者介面、渲染與排程 | MIT。三份套件的 LICENSE 均列 Meta Platforms, Inc. and affiliates。 |
| [idb](https://github.com/jakearchibald/idb) 8.0.4 | IndexedDB 操作 | ISC，保留 Jake Archibald 署名及授權。 |
| [lucide-react](https://lucide.dev/license) 1.94.0 | 按鈕及導覽圖示 | 主要為 ISC，部分源自 Feather 的圖示適用 MIT。整份 LICENSE 同時保留 Lucide 貢獻者與 Cole Bemis 的聲明及適用圖示清單。 |
| [Capacitor](https://raw.githubusercontent.com/ionic-team/capacitor/main/LICENSE) 的 core、android、ios 8.7.1 | JS 與原生容器橋接 | MIT，保留各套件的 Drifty Co. 署名與全文。 |
| [Capacitor App、Share](https://github.com/ionic-team/capacitor-plugins) 8.1.2、8.0.3 | Android 返回鍵與系統分享 | MIT，依個別套件 LICENSE 保留 Ionic 聲明。 |
| [Capacitor Filesystem](https://github.com/ionic-team/capacitor-filesystem) 8.1.6 | 分享檔案暫存及清除 | MIT，保留 2025 Ionic 聲明，另見下方兩個原生檔案系統庫。 |
| @capacitor/synapse 1.0.4 | Filesystem 的間接依賴 | 本機套件的 package.json 記為 ISC，隨附 LICENSE.md 標為 MIT，署名 2025 Ionic。兩者有差異，保留實際授權全文與中繼資料，核對實際是否打包及上游更正。 |
| [tslib](https://github.com/microsoft/tslib/blob/main/LICENSE.txt) 2.9.1 | Capacitor Core 間接依賴 | 0BSD，保留 Microsoft 的 LICENSE.txt 供查核。 |
| [Electron](https://github.com/electron/electron/blob/main/LICENSE) 45.8.2 | Windows 視窗、Chromium 和 Node.js 執行環境 | Electron 本體為 MIT。實際隨附的 Chromium 等元件各有條款，另見第四節。 |

`@types/react` 與 `csstype` 為型別相依項。Vite、TypeScript、tsx、Playwright、Sharp、png-to-ico、Capacitor CLI、electron-builder 為開發、測試或打包工具。若改為散布開發環境、完整 node_modules、工具本身或新增產出程式碼，需另算授權範圍。Electron 雖列在 devDependencies，執行檔會交付給 Windows 使用者，必須納入。

## 三、行動版原生程式庫

### Android

以下依此次 `android/app/build/intermediates/bundle_dependency_report` 內的 release 相依項目、Gradle 設定及本機 Maven POM 整理。相同版本的相關模組合列。這份清單包含透過相依管理進入的項目，並非所有項目都會轉成可執行程式碼。

| 函式庫 | 版本 | 授權依據 |
| --- | --- | --- |
| org.apache.cordova:framework | 14.0.1 | Apache-2.0，連同 [Cordova Android 14.0.1 NOTICE](https://raw.githubusercontent.com/apache/cordova-android/14.0.1/NOTICE) 保留。 |
| io.ionic.libs:ionfilesystem-android | 2.0.0 | POM 指向 [Ionic 上游 MIT 授權](https://raw.githubusercontent.com/ionic-team/ion-android-filesystem/main/LICENSE)，署名 2025 Ionic。發布時核對實際版本。 |
| AndroidX Activity、AppCompat、Core、Fragment、WebKit | 1.11.0、1.7.1、1.17.0、1.8.9、1.14.0 | 相關 POM 均列 Apache-2.0，含對應 KTX、資源輔助套件。 |
| AndroidX Annotation、Annotation Experimental、Collection、Concurrent Futures、CoordinatorLayout | 1.8.1、1.4.1、1.4.2、1.1.0、1.3.0 | Apache-2.0。 |
| AndroidX Arch Core、Lifecycle、SavedState、Core SplashScreen、Core ViewTree | 2.2.0、2.6.2、1.2.1、1.2.0、1.0.0 | Apache-2.0，含 LiveData、ViewModel、Process、Runtime、KTX 等。 |
| AndroidX Emoji2、ProfileInstaller、Startup、Tracing、VectorDrawable、VersionedParcelable | 1.3.0、1.4.0、1.1.1、1.2.0、1.1.0、1.1.1 | Apache-2.0，含 Emoji2 Views Helper 及 VectorDrawable Animated。 |
| AndroidX CursorAdapter、CustomView、DrawerLayout、Interpolator、Loader、ViewPager、ResourceInspection Annotation | 前六個 1.0.0，最後一個 1.0.1 | Apache-2.0。 |
| Kotlin Stdlib、[Kotlin Coroutines](https://github.com/Kotlin/kotlinx.coroutines/blob/master/LICENSE.txt)、JetBrains Annotations | 2.2.20、1.10.2、23.0.0 | Apache-2.0，含 Coroutines Android、Core、Core JVM 和 BOM。 |
| Guava ListenableFuture、JSpecify | 1.0、1.0.0 | Apache-2.0，ListenableFuture 的授權繼承自 guava-parent 26.0-android。 |

除了各 POM 的授權名稱，應檢查實際 AAR、JAR、原始碼套件與上游 NOTICE。[Google 開源授權說明](https://developers.google.com/android/guides/opensource)提供 Android 依賴彙整方式。只按 npm 名稱產生的 notices 不會自動掃描 Gradle 原生依賴。

### iOS 與 iPadOS

- `ios/App/CapApp-SPM/Package.swift` 指定 capacitor-swift-pm 8.7.1，及前述 App、Filesystem、Share 的本機套件。另由 Filesystem 依賴 [ion-ios-filesystem](https://github.com/ionic-team/ion-ios-filesystem) 2.0.1，[上游 LICENSE](https://raw.githubusercontent.com/ionic-team/ion-ios-filesystem/main/LICENSE) 為 MIT，署名 2025 Ionic。應在 macOS 以最終解析的版本重新核對。
- 容器中的 Cordova 相容層需特別注意。雖然 `CapacitorCordova.podspec` 標示 MIT，本機 `CapacitorCordova/CapacitorCordova/Classes/Public/CDVCommandDelegateImpl.m` 等檔案仍有 Apache-2.0 檔頭。保留兩者聲明，核實相符的 Cordova iOS 來源與 NOTICE。不得直接套用 Android 的年份或將兩份視為相同檔案。
- 封存後核對所有 Swift Package、XCFramework、所附授權與 `PrivacyInfo.xcprivacy`。檔案存取原因和開源授權是兩項獨立檢查，另見 [iOS 建置說明](ios.md)。

## 四、Windows 與 FFmpeg

查核時 `release/win-unpacked` 內的 `LICENSE.electron.txt`、`LICENSES.chromium.html` 和 `ffmpeg.dll`，各自與安裝的 `node_modules/electron/dist` 對應檔案 SHA-256 一致。桌面版 `resources/app.asar` 有 `dist/notices.txt`。這些結論僅適用於當次解包結果，正式簽署、重建或調整 Electron 版本後須重驗。

1. [Electron 45.8.2 版本資料](https://releases.electronjs.org/release/v45.8.2)及 [Electron DEPS](https://raw.githubusercontent.com/electron/electron/v45.8.2/DEPS)列 Chromium 156.0.8078.159 和 Node.js 24.24.0。保留 Electron 和 Chromium 的兩份完整授權文件。
2. 該版 [Chromium DEPS](https://raw.githubusercontent.com/chromium/chromium/156.0.8078.159/DEPS) 中的 `ffmpeg_revision` 為 `9db86ce5b5b454dfc96c435f9f0723012980c37f`，來源為 [Chromium 的 FFmpeg 儲存庫](https://chromium.googlesource.com/chromium/third_party/ffmpeg/)。[Electron 編譯設定](https://raw.githubusercontent.com/electron/electron/v45.8.2/build/args/all.gn)包含 Chrome 格式及專有編碼開關。以上可定位上游基準，仍需核實發行二進位實際套用的補丁與建置選項。
3. 依 [FFmpeg 的授權與散布檢核](https://www.ffmpeg.org/legal.html)及 [LGPL 2.1 原文第 4、6 節](https://raw.githubusercontent.com/FFmpeg/FFmpeg/master/COPYING.LGPLv2.1)，確認所用版本的適用條款、動態函式庫使用方式、授權全文與說明，以及使用者如何取得相符的原始碼和建置需要的檔案。未核對完成前，不能單憑 Chromium 的授權清單宣稱已符合所有散布條件。另需按市場、用途和實際支援格式核對編碼技術的權利。
4. 安裝包使用 NSIS。按 [NSIS 官方授權](https://nsis.sourceforge.io/License)核對安裝器、壓縮模組、外掛及輔助程式。各元件可能適用不同條款，請將安裝過程中另行解出的程式一併納入發行檢查。

## 五、發行前比對清單

**建置補充。** 已按[Windows 發行說明](windows.md)整理對應 FFmpeg 基準、九份補丁及設定，源碼壓縮包隨解包版及 MSIX 預覽包提供。每次封裝後請執行跨平台校驗，核對網頁、Windows ASAR、APK、AAB 與 iOS 待建置目錄的共用資產雜湊，包含台灣華語音檔與 `notices.txt`。實際清單以當版產生的 `release/assets.json` 為準。尚未重新編譯 FFmpeg 逐位元比對，也未驗收各商店最終簽署成品。

**1.0.0 候選包抽查。** 當時直接讀取 Android release AAB 與 Windows 解包目錄內的 ASAR，核對下列三份資產。兩包均與來源檔校驗值相同，也均有當次產生的 `notices.txt`。尚未核對 iOS 封存檔。1.1.0 起另需比對上列 `engine/person.task`。檔案相同只證明複製完整，仍須確認授權清單內容以及最終簽署版。

| 資產 | SHA-256 |
| --- | --- |
| engine/pose.task | `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` |
| engine/vision_wasm_internal.js | `67b4ad679449712b3711f2979a580f893980e05e6ccec74c89149094387ed8b4` |
| engine/vision_wasm_internal.wasm | `19a52123f13011bc106556d5c40f5deda922e01220ebb9acca9b2c7292bd0122` |

- [ ] 以實際發行鎖檔與封裝內容比對 `scripts/assets.mjs` 產生的 `notices.txt`。逐項確認模型來源、模型授權、套件 LICENSE／NOTICE、Synapse 授權差異、tslib 和原生相依元件。合併相同條文時保留各自的署名與適用範圍。
- [ ] 在 Android AAB 的 `base/assets/public/`、Apple 封存 App 的網頁資源目錄及 Windows 的 ASAR 中檢查模型、WASM、授權文字與檔案校驗值。逐平台斷網開啟「開源授權」，捲到末尾確認完整可讀。
- [ ] 保留最終版相依清單、原始來源版本、授權文件與可供使用者取得的適用原始碼。檢查補丁及修改聲明。原始碼提供方式未確定時，不填入虛構的下載頁或聯絡方式。
- [ ] 以正式成品執行[隱私與連線測試](privacy.md)。同步修訂使用者政策、商店揭露與 App 內文字。
- [ ] 另查核介面圖像、教學內容、示範影片、音訊、商店截圖及球員肖像的使用權。研究引用不等於已取得原始影片或圖片的商業散布權。避免把個人測試影片、未授權賽事片段或暫存資料包進產品。
