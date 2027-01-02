# DinkScope 的 iPhone 與 iPad 建置及驗收

**目前提供 Xcode 專案原始碼。** 尚未完成 Xcode 建置、Apple 簽章、iOS 模擬器及實機驗證，目前沒有可供安裝的 iPhone 或 iPad 版本。

已完成 Xcode 專案、共享 Scheme、啟動畫面、權限、隱私清單與 CI 指令的靜態檢查。模擬器腳本的四項測試使用模擬指令，涵蓋選機型、辨識白屏與啟動畫面、指令順序和錯誤清理。

## 專案設定

| 項目 | 設定 |
| --- | --- |
| 應用程式 | DinkScope，繁體中文，支援 iPhone 與 iPad |
| 最低版本 | iOS／iPadOS 16.4。專案及 target 的 Debug、Release 都設為 16.4。 |
| 建置工具 | 最新 Node.js 24.x、npm、Xcode 26 以上、iOS 26 以上 SDK。冷啟動測試另需安裝 iOS 26.x 模擬器執行環境。請同時核對 [Capacitor 8 文件](https://capacitorjs.com/docs/v8/ios)與 [Apple 當期提交門檻](https://developer.apple.com/support/upcoming-requirements/)。 |
| 專案與相依套件 | 開啟 [App.xcodeproj](../ios/App/App.xcodeproj/project.pbxproj)，使用 [App Scheme](../ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme)。Swift Package Manager 的 CapApp-SPM 由 Capacitor 產生。 |
| Bundle ID | 暫定 `app.dinkscope.coach`。上架前確認開發者團隊可使用此識別碼。如有變動，同步修改 Xcode 兩個 target 設定、Capacitor 設定及描述檔。 |
| 版本 | 內測版 1.19.0，對應 package.json，專案建置號 24。上傳相同版本的新組建時遞增建置號。 |

## 在 Mac 建置

從專案根目錄執行。首次安裝 npm 套件與解析 Swift 套件需要連線。Web 程式、模型或外掛有變更時重新建置與同步，避免使用過期的 public 目錄。

```bash
export ELECTRON_SKIP_BINARY_DOWNLOAD=1
npm ci
npm test
node --test scripts/ios-simulator.test.mjs
npm run build
npx --no-install cap sync ios
plutil -lint ios/App/App/Info.plist ios/App/App/PrivacyInfo.xcprivacy
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath .work/ios-simulator CODE_SIGNING_ALLOWED=NO build
```

### 以全新的 iPhone 和 iPad 模擬器檢查首頁

在 Xcode → Settings → Components 確認有 iOS 26.x 的 Simulator runtime，並確認目前的 Xcode 是命令列使用的開發環境。SDK 和可開機的 runtime 是兩個不同元件。參閱 [Apple 模擬器安裝說明](https://developer.apple.com/documentation/safari-developer-tools/adding-additional-simulators)和 [Xcode 命令列工具參考](https://developer.apple.com/documentation/xcode/xcode-command-line-tool-reference)。

```bash
xcrun simctl list runtimes --json
node scripts/ios-simulator.mjs \
  .work/ios-simulator/Build/Products/Release-iphonesimulator/App.app \
  .work/ios-home
```

[冷啟動腳本](../scripts/ios-simulator.mjs)從 iOS 26.x 的已安裝版本中選出同時支援 iPhone 和 iPad 的最新版本，優先使用 Pro Max 和 13 吋 iPad Pro。若沒有可用組合，流程會回報失敗。操作方式參考 Apple 的 [Simulator 自動化示範](https://developer.apple.com/videos/play/wwdc2019/418/)及[螢幕擷取指令](https://developer.apple.com/library/archive/documentation/IDEs/Conceptual/iOS_Simulator_Guide/InteractingwiththeiOSSimulator/InteractingwiththeiOSSimulator.html)。

- 兩種機型依序建立獨立的臨時模擬器。只對剛建立且格式正確的 UDID 執行開機、等待就緒、安裝本次編譯的 App、首次啟動與截圖。成功或發生錯誤皆會嘗試關機、刪除該模擬器。流程不指定既有裝置，也不會連到個人手機。
- 每兩秒擷取一次，最多十五次。連續兩張畫面須包含符合首頁標誌、主按鈕、亮字及深色背景的色塊，接著確認應用程式仍能正常結束。此檢查只能篩除一部分啟動失敗。若改了品牌色或首頁布局，需重新檢查判定條件。
- 到 `.work/ios-home/run-*/` 檢視 `iPhone.png`、`iPad.png` 與 `results.json`。核對系統與機型、繁中標題、匯入影片和錄影按鈕、底部或頂部選單及安全區。當流程失敗，PNG 可能是最後一張錯誤畫面。請勿直接當作上架素材。

### 實機與正式封存

[Apple 建議在實際裝置執行驗證](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)，尤其是錄影、硬體解碼和模型速度。實機開發時在 Signing & Capabilities 選自己的 Team，保留 Automatic，選取已配對的實機後執行。

在 Xcode 選取 iOS 實機目的地，確認行銷版本、建置號與 Team 後使用 Product → Archive。在 Organizer 檢查隱私報告、驗證封存檔及匯出簽章版本。保留對應的 xcarchive、dSYM、建置紀錄與程式版本。TestFlight 和 App Store 發行須有 [Apple Developer Program 資格](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases)。

## 可選的 GitHub Actions 建置

[iOS 工作流程](../.github/workflows/ios.yml)在相關 pull request 和手動觸發時，先於 GitHub 的 [macOS 26 執行器](https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md)安裝鎖定套件、跑單元測試、同步資源並編譯 Release 模擬器版本。接著檢查成品的 Bundle ID、版本、SDK、權限、隱私清單、三個外掛、本機模型與 WebAssembly，再執行上述兩種機型的冷啟動檢查。這個作業不讀簽章祕密。

在 Actions 的執行紀錄中開啟 `DinkScope-Simulator-執行編號-嘗試次數`，可下載生成的 PNG 及機型、系統版本、畫面尺寸和失敗清單。保留三天。啟動測試失敗也會嘗試留下已產生的檔案。任一機型失敗會阻止後續封存。

如要在 CI 產生正式簽章 IPA，請依 [GitHub 的 Apple 簽章說明](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications)準備金鑰。建議將儲存庫設為私人、保護預設分支，並在 `ios-release` Environment 限制部署分支和審核人。建置產物可能讓儲存庫讀者取得尚未發表的程式與符號檔。

| Environment secret | 用途 |
| --- | --- |
| `IOS_DISTRIBUTION_P12_BASE64` | 含私鑰的 Apple Distribution 憑證，匯出為有密碼的 p12 後以 Base64 編碼 |
| `IOS_DISTRIBUTION_P12_PASSWORD` | 上述 p12 的密碼 |
| `IOS_APPSTORE_PROFILE_BASE64` | 同團隊、同 App ID、含此發行憑證的 App Store Connect 描述檔，以 Base64 編碼 |

請勿把私鑰、密碼或完整 Base64 貼到工作紀錄、程式庫或日誌。從 Actions 選 iOS → Run workflow，選預設分支，啟用 `archive`，輸入未使用的正整數建置號。若留空則取工作流程執行序號，重跑同一次作業不會自動遞增。

簽章作業驗證描述檔用途、期限、App ID 與團隊，使用暫時鑰匙圈及 [Xcode 的描述檔位置](https://developer.apple.com/documentation/xcode-release-notes/xcode-16-release-notes)。它會執行 archive、以 `destination=export` 匯出 IPA，再核對簽章與建置號。封存作業只保留 IPA 和 dSYM 壓縮檔三天。**沒有自動上傳至 Apple 或提出審查。** 需要長期保留整份 xcarchive 時使用本機 Xcode 封存。

## 權限、隱私與資料流

- [Info.plist](../ios/App/App/Info.plist) 含相機、麥克風與相簿的繁中用途說明。錄影使用系統相機，可能含環境聲。動作推論使用畫面。使用者匯入既有影片時，系統挑選器可只交付所選內容，無需在啟動時請求完整相簿權限。參見 [Apple 媒體授權](https://developer.apple.com/documentation/avfoundation/requesting-authorization-to-capture-and-save-media)與[相簿選擇器](https://developer.apple.com/documentation/photokit/delivering-an-enhanced-privacy-experience-in-your-photos-app)。
- 報告、技能紀錄、選擇保留的影片等由 WKWebView 的 IndexedDB 管理。分享時將文字、JSON 或無聲精華影片暫存在 App 的 Cache 目錄，交由系統分享介面，下次啟動時嘗試清理。收件者、分享目的地與使用者另存的副本在 App 控制範圍之外。系統備份、儲存空間回收和解除安裝也可能影響資料。
- [PrivacyInfo.xcprivacy](../ios/App/App/PrivacyInfo.xcprivacy) 已加入 App 的 Copy Bundle Resources。依 [Capacitor 8 Filesystem 指引](https://capacitorjs.com/docs/v8/apis/filesystem)聲明檔案時間戳 API 與 `C617.1` 用途。本版本按本機分析、未追蹤、無開發者收集資料的設計填寫。送審前檢查實機網路流量、第三方程式碼與封存檔隱私報告，再依 [Apple 資料收集定義](https://developer.apple.com/app-store/app-privacy-details/)核實商店欄位。
- [SceneDelegate.swift](../ios/App/App/SceneDelegate.swift) 進入背景時暫停網頁媒體並遮住視窗，降低[切換 App 時縮圖](https://developer.apple.com/documentation/uikit/uiscenedelegate/scenedidenterbackground(_:))暴露球員畫面的風險。回到前景才移除遮罩。一般截圖與螢幕錄影仍可用。

## 上架前實機驗收

- [ ] 以 iPhone 相機拍攝通常及慢動作影片，核對方向、時間表與[逐格定位](frame-step.md)。遇到裁切或變速映射時核對不支援提示，確認未驗證時不會顯示已定位。
- [ ] 在有權使用的雙打片段執行[多人追蹤](people.md)，試用單張與整段更正，模擬切背景、旋轉及取消。確認非選定骨架不進入備份。
- [ ] 匯入固定全景，於[球場定位](court.md)觸控四角並微調，核對同時載入第二個解碼播放器時的記憶體、原片位置、落點備註、存檔及重開。

至少涵蓋最低支援版本附近的 iPhone、現行 iOS 的 iPhone、iPad 直向與橫向。逐項記錄裝置、系統、建置號、影片格式、預期結果與實際結果。遇到問題應保留最短可重現片段並遵守球員授權。

- [ ] 飛航模式首次啟動。匯入本機 H.264 MP4，能離線完成骨架推論與重播，模型未從外部下載。
- [ ] 驗收 1.3.0 發球快掃。離線匯入從開局起、兩條底線都入鏡的影片，選單打或雙打後按「快速找發球」。在 iPhone 和 iPad 上逐筆回看發球候選。從開局起且無漏球的影片，勾選顯示勝方建議，核對換邊與雙打換人。檢查旋轉後仍能操作，匯入後須逐球確認勝方才計分。
- [ ] 測試相簿 MOV／HEVC、直式旋轉影片、檔案挑選器、錄製新片及取消。遇到不支援的編碼能清楚提示，原始檔不受影響。
- [ ] 首次拒絕相機或麥克風後仍能選既有影片。從系統設定恢復權限後可重試。
- [ ] 在 iPhone 和 iPad 斷網開啟[動作練習](live-coach.md)。拒絕相機後，試用正手抽球、單手反手抽球、正手下手發球（球不落地就打）及正反手丁克示範。切換左右手，確認教練拿拍的手與所選持拍手一致，並核對俯視示意的方向。示範和試音都應可用。
- [ ] 在「動作練習」選「四拍跟練」，依序試中文、數字及關閉口令。每 6 秒空揮一次，一組 5 次共 30 秒。檢查口令、亮格、中途停止，直放、橫放與 iPad 分割視窗均須檢查。無須啟動鏡頭，不評估使用者是否有揮拍。
- [ ] 匯入正面練習影片，逐拍核對手腕與肩髖。正手抽球拉拍時，沒拿拍的肩膀靠前，單手反手則是拿拍的肩膀靠前。直線丁克以身前輕推為主。發球轉身較小不應因此判為需修正。肩髖方向不夠清楚時，確認顯示「轉身未判讀」，仍可查看該拍可用的手腕結果。
- [ ] 從練習影片找一拍沒有修正提示的完整揮拍，按「選這拍做對照」。留在「動作練習」匯入同球種另一段影片，核對兩拍的手腕路徑依拉拍、送拍進度對齊，並比較可辨識的肩髖轉向，教學參考區與原有判讀不變。換球種時不得套用，離開「動作練習」後須清除。
- [ ] 斷網操作「耳機試音」與「台灣華語 · 試聽教練口令」，確認「教練音量」只影響口令。鎖定螢幕、切換 App 時練習語音停止，回到前景不自動重啟。另到「拍攝指南」啟用構圖檢查，確認只取影像、不錄影、不收音，關閉或切到背景時停用鏡頭。
- [ ] 從「動作練習」進入「用練習影片比對」，從單人正面影片選取 1 至 30 秒。核對相簿權限用途、鏡像還原、單拍慢放及手腕路徑逐點定位。若有「看拉拍時的肩髖」或「看送拍時的肩髖」，點選後核對原片位置。另試點選與取消選人、改選、取消比對、切到背景、換片與關閉。若需 iOS 私有快取，核對關閉和異常重啟時整支暫存影片的清理結果。
- [ ] 完成練習影片比對，檢查最近 30 拍與整組次數。確認「照片」和紀錄庫未新增練習影片。比較按「加入訓練計畫」前後的本機與備份資料，確認只有練習項目與建議文字，未加入原片、肩髖資料或手腕路徑。
- [ ] 檢查遮擋、多球員框選、低光與空場。不得把無法辨識的片段當成有效評量。依[技能分級案例](grading.md)驗證 8/10 和 9/10 的邊界。
- [ ] 切換背景、鎖定螢幕、回到前景。檢查應用程式切換器縮圖、媒體暫停及遮罩消失，沒有重複網頁或音軌。
- [ ] 旋轉畫面、調整文字大小、開啟 VoiceOver。確保安全區、影片控制項和鍵盤不遮住操作。iPad 分享浮窗能正常取消與完成。
- [ ] 分別保留和不保留影片，關閉重開後檢查報告、球員隔離及分享內容。刪除影片、刪除球員後再確認資料。測試可用空間不足時仍能保留舊資料。
- [ ] 完成 TestFlight 實測及發行帳號、支援與[隱私政策網址](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy)、摘要、截圖、年齡及[出口合規](https://developer.apple.com/help/app-store-connect/manage-app-information/determine-and-upload-app-encryption-documentation/)確認。詳見[商店檢核表](store.md)與 [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)。
