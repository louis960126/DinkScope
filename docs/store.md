# DinkScope｜繁體中文上架文案與送審檢核表

規格查核日為 2026 年 12 月 20 日。以下為 DinkScope 1.19.0 內測版草稿，供各平台實機驗收後使用。Android 與 iOS 專案建置號為 24，Windows MSIX 版本為 1.19.0.0。正式名稱、發布者、客服信箱、隱私及支援網址尚待確認。尚未完成正式發行簽章、上傳或送審。商店規格可能變更，提交當日請複核官方頁面與帳號實際顯示的要求。

## 一、送審前要確定的資料

| 項目 | 建議或待確認內容 |
| --- | --- |
| 產品與識別碼 | 暫名 DinkScope。Android 套件名稱與 iOS Bundle ID 暫用 `app.dinkscope.coach`。確認發布者有權使用名稱與識別碼、三個後台均可用，再固定正式設定。Windows 商店身分另依 Partner Center 辦理。 |
| 商店分類 | 建議優先選運動類，語言選繁體中文。實際販售市場、價格、是否開放兒童與支援裝置由發布者依成品設定。 |
| 發布者及聯絡方式 | 提供開發者真實姓名或公司名稱、可回覆的支援信箱、隱私聯絡人、審查窗口及各地區所需的商家資訊。避免把私人簽章、密碼或金鑰放入版控。 |
| 公開網頁 | 準備可從外網讀取的隱私政策與支援網頁。放入真實聯絡方式，再從行動網路及無登入視窗確認網址可用。開發機網址和本機檔案不能充當商店連結。 |
| 實際能力 | 核對[功能清單](features.md)並附上三平台實測結果。上架文案中每項能力應能在送審版本重現。特別檢查[無聲精華](highlights.md)的編碼與分享支援，未驗證的平台請移除相關文案。 |
| 1.19.0 內測範圍 | 獨立的本機離線練習頁只供內部測試。各平台是否隨附此檔案，依實際封裝內容確認。商店文案與截圖只介紹該平台已驗收的 App 功能。 |

### 客服與隱私網頁

執行 `node scripts/support.mjs` 會產生 `release/support-draft/index.html` 和 `privacy.html`。這是標明草稿的本機預覽，無外部程式或字型，未發布。內文只取[政策稿](privacy.md)使用者章節，不包含內部附錄。

確認產品名稱、實際資料流程和發布者後，可複製 [publisher.example.json](publisher.example.json) 至 `.work/publisher.json`。依序填入可公開的發布者名稱、支援信箱、生效日（YYYY-MM-DD）、網站紀錄和保留方式、客服資料用途與期限、政策更新方式。請勿填寫密碼或私鑰。執行 `node scripts/support.mjs .work/publisher.json` 可在 `release/support-site/` 產生供發布者審閱的靜態頁面。必填欄空白、日期或電子郵件格式不符時會停止。

產生檔案不會上傳。確認主機條款、適用市場及營運方式後再公開部署，從未登入裝置驗證支援和隱私兩個網址。最後將正式位址填入各商店與應用程式對應頁面，重測提交組建。

## 二、可貼入商店的繁中草稿

### 1.19.0 動作練習功能摘要

> 選好持拍手，跟著四格示範和台灣華語口令空揮。想看自己的動作，匯入一段正面練習影片，逐拍回看手腕路徑和肩髖轉向。

### Apple App Store

| 欄位 | 草稿 |
| --- | --- |
| 名稱 | DinkScope 匹克球動作分析 |
| 副標題 | 四拍跟練、影片比對與比賽回看 |
| 宣傳文字 | 正手抽球拉拍時，髖部有跟著肩膀轉嗎？跟著台灣華語口令慢練，再從自己的影片對照手腕路徑和肩髖轉向。 |
| 關鍵字 | 正手抽球,反手抽球,網前小球,接發球,丁克球,第三拍,截擊練習,pickleball |

[名稱與副標題](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/)各限 30 字元。[版本資料](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/)中宣傳文字限 170 字元，描述限 4,000 字元，關鍵字限 100 位元組。上列關鍵字以 UTF-8 計 92 位元組。完整描述見下方共用稿。

### Google Play

| 欄位 | 草稿 |
| --- | --- |
| 應用程式名稱 | DinkScope 匹克球動作分析 |
| 簡短說明 | 聽台灣華語口令跟著四拍空揮，再匯入影片比對手腕路徑和肩髖轉向。賽後回看球路、落點和雙打隊形，依可辨表現逐人估級。 |

[Google Play 商店資料規格](https://support.google.com/googleplay/android-developer/answer/9859152?hl=en)中名稱、簡短說明與完整說明依序限 30、80、4,000 字元。完整說明見下方共用稿。

### Microsoft Store

| 欄位 | 草稿 |
| --- | --- |
| 商品名稱 | DinkScope，使用後台實際保留的名稱 |
| 簡短描述 | 在大螢幕回看匹克球比賽，核對每位球員的球路、落點與站位。從報告跳回原片，再把問題交給教練。 |
| 產品特色，每點各填一欄 | 左右手四格示範，含正手及單手反手丁克球／台灣華語四拍跟練，免開相機／從練習影片選一拍，對照手腕路徑與肩髖轉向／本機分析單雙打比賽／逐人估級與戰術回看／疊看人體骨架及關鍵時間／儲存語音註記／匯出教練邀請並匯入回覆 |

[Windows EXE 商品頁規格](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/add-and-edit-store-listing-info)中描述最多 10,000 字元，簡短描述最多 1,000 字元。完整描述見下方共用稿。

### 三平台完整描述

> 對手觸球時，兩人都已到前場嗎？選「整場比賽分析」，匯入單打或雙打影片，從幾次關鍵交換回看回球、落點與補位。
>
> 一個人練球時，打開「動作練習」。選好持拍手，看正面四格示範和俯視圖。正手抽球可切換開放式或跨步式，另外還有單手反手抽球、正手下手發球、正手丁克和單手反手丁克。
>
> 戴上耳機，按「耳機試音」，調整「教練音量」。展開「台灣華語 · 試聽教練口令」，聽一句動作要領。按「四拍跟練」，跟著亮格和中文或數字口令慢練，30 秒空揮 5 次。跟練不開鏡頭，畫面上的次數是播放進度。
>
> 正手抽球拉拍時，沒拿拍的肩膀朝向來球。單手反手抽球則換拿拍的肩膀靠前。直線丁克只需小幅輕推。發球可以觀察肩髖轉動，單一鏡頭無法判定發力先後。若顯示「轉身未判讀」，仍可查看能辨識的手腕動作。教學範圍未經官方認證，影片比對不判斷觸球、違例或得分。
>
> 想看自己的動作，先用系統相機從正前方錄影，拍到雙肩、兩側髖部、手肘和手腕。從「動作練習 → 用練習影片比對」選取 1 至 30 秒，保留一秒停穩的預備姿勢，以及完整的拉拍、送拍和回位。若有其他人入鏡，可點自己的胸口指定追蹤目標。
>
> 慢放一拍，拖動手腕路徑圖下方的滑桿，就能對照原片。若有「俯視估計」，點拉拍或送拍的肩髖圖，可跳到原片的那一刻。找一拍沒有修正提示的完整揮拍，按「選這拍做對照」，比較同球種另一拍的手腕高度和肩髖轉向。離開「動作練習」即清除對照。
>
> 影片比對可回看最近 30 次可比對的揮拍。青色圓點代表拉拍，橙色方點代表送拍。需要調整時，按「聽修正提示」。如果還有不同的轉身提醒，可另按「聽轉身提示」。每拍只把第一個修正重點計入統計。想留下練習重點，按「加入訓練計畫」保存文字。影片與本組比對資料不會加入練習項目。
>
> 拍攝整場比賽時，請固定鏡頭、保留正常速度並拍到球場四角。支援相機的裝置可另到「拍攝指南」檢查畫面穩定度、場角與全身構圖。預覽不錄影、不收音。錄好後匯入，再選取 1 秒至 90 分鐘的範圍。較長影片的處理時間與可用記憶體依裝置而異。
>
> 想從開局逐球回看？選單打或雙打，按「快速找發球」，就能離線找出可能的發球時間。請讓兩條底線都入鏡。重播、換邊或同色球衣可能讓候選漏掉或重複。完整連續的比賽可勾選顯示勝方建議。匯入候選後，請依原片逐球確認勝方才計分。快速模式不估級或測速。
>
> DinkScope 在本機追蹤球員、球路及可能的拍面位置，標示擊球和彈跳候選。校正與飛行資料充分時，可估算一段球路的平均速度。請從原片核對球員和球路，必要時手動修訂。球員交錯、模糊或遮擋會造成漏測。
>
> 逐人估級不必先填自評。系統依本場可辨的回球、移動及站位提供練習參考。證據有限時只顯示初步區間，資料不足時暫不估級。可將個別問題和摘要匯出成邀請檔，自行交給教練，再匯入對方交還的回覆檔。App 沒有線上教練媒合或代送服務。
>
> 選一段自己的匹克球影片，設定持拍手、拍攝方向與動作。DinkScope 在裝置上估計人體骨架，標出值得回看的時間。側拍可以查看屈膝與手肘夾角，正面或背面適合觀察雙腳站距和髖部側移。畫面中看不清的部位可能沒有讀值。
>
> 部分 MP4 與 MOV 可以逐格回看。若固定鏡頭拍到球場四角，可在報告中依序點選四角，查看雙腳位置推估的站位分布，手動標記彈跳落點。
>
> 練球影片太長？用「多段分析」找出畫面變化明顯的時段。預覽後自行調整範圍和球種，再一次分析多段。每段都會存下骨架與報告，批次分析不保留原片。
>
> 逐球標記自己的球種、正反手和結果，在「跨影片觀察」裡查看多次練習的延續、致勝與失誤。單段分析若選擇保留原片，就能從代表拍次回到當時的畫面。
>
> 想知道下一步該練什麼？由自己或教練觀察正手、反手、發球、接發球、網前小球、第三拍、截擊、站位與戰術。可再加入十球測試和實戰觀察，找出限制目前表現的項目。保留練習報告，下次用相同條件複測。
>
> 在支援錄音的裝置上，可以為單段動作留下語音註記。球員備份預設排除錄音，勾選才會加入。整場備份含已儲存的教練問答。備份不含原片，請另行保存影片。匯出檔未加密，請先檢查內容，並取得拍攝、錄音與分享同意。
>
> 單人動作建議近拍全身。量測和估級受取景、對手與樣本影響。自動估級尚未經教練盲評校準。結果只供練習參考，不能用作 DUPR、官方排名、判線、正式比賽裁決或醫療診斷。

### 支援影片編碼且已通過實機驗收時加上

> 想把幾次擊球交給教練討論？從同一支原片勾選合計最多 90 秒的片段，在裝置上製作無聲精華。影片保留完整畫面，框選球員不會遮蔽旁人。請在分享前確認所有入鏡者都同意。

## 三、素材規格和拍攝清單

| 商店 | 需準備的素材 | 來源 |
| --- | --- | --- |
| Apple | 依目前 iPhone、iPad 雙裝置目標，準備 iPhone 動態島中尺寸如 1206 × 2622、大尺寸如 1320 × 2868、iPad 13 吋如 2064 × 2752 的實際畫面。可使用橫向對應尺寸。各提交尺寸 1 至 10 張 PNG 或 JPEG。iOS 圖示設計基準為 1024 × 1024，檢查封存成品的圖示。 | [Apple 截圖規格](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) · [圖示指南](https://developer.apple.com/design/human-interface-guidelines/app-icons) |
| Google | 512 × 512 的 32 位元 PNG 圖示，含透明通道，最多 1024 KB。1024 × 500 主視覺使用 JPEG 或無透明通道的 24 位元 PNG。手機截圖 2 至 8 張，每邊 320 至 3840 像素，每張最多 8 MB，建議使用 1080 × 1920 或 1920 × 1080。平板、摺疊裝置等另按實際發行範圍準備。 | [Google Play 圖像素材](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en) |
| Microsoft | EXE 提交準備正方形商店圖示與 1 至 10 張桌面截圖，建議至少 4 張。可另備 2:3 直式海報。每個支援的裝置系列比對 Partner Center 圖像欄位。 | [Microsoft Store 圖像規格](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/screenshots-and-images) |

建議共用以下七幕的內容順序，三平台分別拍攝實際介面。優先使用已取得商業展示同意的自錄片，採用示範姓名並隱去真實檔名、通知及旁人資料。畫面上的骨架、量測值和報告應與對應影片一致，禁止拼接虛構分數或效果。

| 順序 | 畫面 | 可選圖說 |
| --- | --- | --- |
| 1 | 以已獲授權的定鏡雙打影片顯示球場、球員和球路候選 | 從整場回到關鍵一拍 |
| 2 | 展開個人估級，保留原有範圍、證據完整度與限制 | 逐人看估級依據 |
| 3 | 在對手觸球時檢視雙打隊形和落點 | 和搭檔一起看補位 |
| 4 | 單人側拍疊加骨架及語音時間標記 | 慢放看揮拍，記下練習重點 |
| 5 | 顯示已獲授權的教練回覆與建議練習，遮去個資和邀請碼 | 用回覆檔帶回教練的建議 |
| 6 | 以已取得展示授權的單人練習影片，顯示拉拍時的原片、手腕路徑和肩髖俯視估計 | 回到拉拍這一刻，看手腕高度和肩髖轉向 |
| 7 | 從「動作練習」顯示左右手四格示範、四拍亮格與台灣華語口令選項 | 免開鏡頭，聽四拍練空揮 |

## 四、資料使用與審查說明

**發布前依實際網路與檔案行為作答。** [Apple App Privacy](https://developer.apple.com/app-store/app-privacy-details/) 和 [Google Data safety](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)均區分裝置內處理與資料傳出。只在本機使用的資料，和送往分析服務、第三方套件、支援信箱或分享目的地的資料要逐項核對。不要僅憑「離線」二字勾選全無蒐集。

| 資料 | 發布前要核對及公開說明的內容 |
| --- | --- |
| 影片與原音 | 單段分析選擇保留原片時，副本包含所選時段以外的畫面及原有音軌。批次分析逐段儲存骨架和紀錄，不保留原片。刪除本機紀錄不會刪除相簿原片。 |
| 即時預覽和麥克風 | 使用者在「拍攝指南」啟用[構圖檢查](camera-guide.md)時才開啟即時預覽。本機處理，不錄影、不收音。[動作練習](live-coach.md)的示範、四拍跟練、試音及影片比對都不啟用相機或麥克風。台灣華語口令預先合成，透過系統媒體輸出播放。單段語音註記只要求音訊，最多 4 則，每則最多 30 秒。另用系統相機錄影可能同時收音。 |
| 影片比對與練習建議 | 自備影片選取 1 至 30 秒，不主動儲存原片。iOS 播放失敗時可能暫存整支影片，關閉時嘗試清除。點選追蹤使用位置、移動、身體比例和衣色。衣色不寫入比對結果或備份。影片比對的手腕路徑、肩髖資料及本組數據只供當次查看。對照拍僅在同一次「動作練習」、同球種間使用，離開後清除。使用者按「加入訓練計畫」才另存練習標題與建議文字，並可隨球員備份匯出，練習不附影像或座標。 |
| 整場追蹤和估級 | 核對[球員與拍面](match-players.md)、[飛行段速](match-ball.md)、[估級與戰術](match-skill.md)的實機表現。整場分析儲存多位球員的編號、暱稱、座標、球路、速度及修正，保留原片比對碼，沒有另存整支比賽影片。 |
| 發球快掃與計分 | 檢查儲存及匯出的發球時間、場端、換發線索、勝方建議和已確認結果。快速模式不保留原片或球衣特徵。核對備份還原後仍可區分待核對與已確認的回合。 |
| 教練問答 | 使用者自行交付邀請和回覆 JSON。邀請含問題、場內代號與起訖時間。預設另附觀察與摘要。可改為只附問題或一併分享估級。回覆含暱稱、文字和選填時間。邀請碼只用於比對，應另行確認對方身分。14 天期限不會抹除收件端副本。 |
| 備份 | 球員備份預設排除錄音，使用者可勾選加入。球員備份及單場備份均包含所選比賽的追蹤和已存教練問答，不含影片。檔案未加密。還原限制為 32 MiB 以內、符合格式和數量要求的第 1 版 JSON。 |
| 地標、報告與球員資料 | 核對球員代稱、持拍手、地標時間序列、逐球標記、來源分組碼、技能觀察、訓練紀錄與備註的儲存位置、保存期間、刪除方式和裝置備份行為。[球員備份](backup.md)含來源分組關係，不含影像。 |
| 匯出與分享 | 無聲精華含完整畫面及旁人，無 App 骨架、註記或原音。桌面下載，行動版以分享暫存交給系統選單。核對取消、接收端開檔、下次啟動時的暫存清理。交給其他人的檔案須另行處理。依 Google 對使用者主動分享的條件判斷是否適用例外。 |
| 開發套件與連線 | 清空測試環境後重測首次啟動、斷網分析及重新連線，核對模型、錯誤回報、更新檢查、遠端字型、外部連結及分析服務。記錄每一項傳出內容和目的地。 |

### 給審查人員的操作說明草稿

送審時另備兩支有權提供審查人員使用的影片，一支單人近拍，另一支定鏡比賽。請勿直接使用內部測試片。逐平台核對操作與影片實際結果後再貼入 Notes for Review。

> No sign-in is required. Select the supplied local video of a single player, set the playing hand and camera view, choose the stroke and select a short segment. Start the analysis. Review the skeleton overlay and jump to a marked moment. Under 逐球標記, mark the player as 本人 and log a shot and its outcome. Save the report.
>
> To try match analysis, open 整場比賽分析, select 匯入比賽影片, choose the fixed-camera match and tap 開始整場分析. Review the player numbers and the shot timeline. Estimates reflect visible play only. Sparse evidence can produce a range or no estimate. Save the result and keep the original video separately.
>
> To try the offline serve scan, import the full match with both baselines visible. Choose singles or doubles and tap 快速找發球. For a continuous recording starting at 0–0, check 影片從開局開始且沒有漏球，顯示勝方建議 under 發球候選. Leave it unchecked for highlights. Check the opening court ends, side changes and any replays. Import the list and confirm each rally winner under 比賽計分. Scoring pauses at the first unconfirmed rally.
>
> To try coach feedback, open 請教教練 in a saved match and create a 14-day invitation. Export the invitation JSON. In 紀錄庫, use 教練回覆球員 to open that file, write feedback and export the reply JSON. Return to the saved match to import and accept the reply. Users transfer these files themselves. No online coach account or messaging service is involved.
>
> Camera and microphone access are optional. Under 拍攝指南, start the framing check and explicitly enable the camera for a local preview without audio or recording. Stop the preview.
>
> Open 動作練習. Choose your playing hand and a stroke. The four illustrations show the ready position, backswing, hitting position and follow-through. The forehand drive offers two stances. You can also try a one-handed backhand drive, a forehand underhand volley serve and either dink direction.
>
> Tap 耳機試音 to check the current audio output and adjust 教練音量. Open 台灣華語 · 試聽教練口令 to hear a sample cue. Tap 四拍跟練 for a 30-second set of five shadow swings. Choose Mandarin words, numbers or visual cues only. The counter shows playback progress. This exercise uses no camera or microphone and does not assess the user’s movement.
>
> To review an existing clip, open 動作練習 and tap 用練習影片比對. Tap 選擇練習影片 to load a local practice video. Choose a single stroke type and a 1–30 second segment that begins with one second in a steady ready position. If there are other people in the frame, tap your chest to select yourself. Tap 開始影片比對. For a detected swing, tap 慢放這一拍 or step through the wrist positions to seek in the source video. When available, tap a shoulder and hip diagram under 俯視估計 to seek to the backswing or follow-through. Tap 聽修正提示 when a correction is available. The app does not save a copy to the library. iOS may temporarily cache the entire file for playback.
>
> Select a complete swing with no correction prompt and tap 選這拍做對照. Review another swing of the same type in this session, or import another clip without leaving 動作練習. The dashed path shows the selected swing. Wrist heights are compared at the same relative point in each phase. If both swings have sufficient shoulder and hip data, compare the overhead diagrams. When hands differ, the reference path and diagrams are mirrored. The teaching ranges stay fixed. Tap 清除對照 or leave 動作練習 to clear the selection.
>
> The clip review keeps wrist paths, shoulder and hip estimates, and swing statistics in memory during this session. When 轉身未判讀 appears, there is insufficient evidence to assess rotation. Wrist feedback may still be available. Tapping 加入訓練計畫 saves the suggested drill as text. Prerecorded Taiwanese Mandarin cues play offline. Leaving the practice screen or putting the app in the background stops the cues.
>
> To record an audio note for a single clip, use 在目前時間錄音 and save the entry. Audio notes are excluded from player backups by default. File import and written notes work if access is denied.
>
> To try batch analysis, open 多段分析 with a local video, tap 掃描動作 and preview the suggested intervals. Adjust the selections and choose the stroke for each interval. Batch analysis saves individual reports without retaining the video. On supported devices, 匯出無聲精華 exports selected intervals as a silent video.
>
> Under 球員分級, open 跨影片觀察 to review the manually tagged shots. Enter observations for all eight skills to see a training estimate. Ten-ball tests are optional. The app does not issue official player ratings. To check data controls, export a report and delete the saved entry.

## 五、逐平台送審檢核表

### 三平台共用功能驗收

- [ ] 離線測試「快速找發球」，確認從開局起無漏球後勾選顯示勝方建議，核對開局近端、發球得分制、雙打換人及換邊。用含重播或遮擋的影片檢查漏球與重複候選。匯入後逐球確認勝方，檢查計分在第一筆待核對回合暫停。舊版測試數據僅適用於當時流程，請另行記錄本版結果。
- [ ] 以已獲授權的單打與雙打原片核對場地、換邊、遮擋、事件修訂、估級證據和速度單位。低品質影片不得僅靠站位產生等級。分別驗證重新連結原片、刪除問題與回覆、單場備份及還原。
- [ ] 拒絕相機和麥克風後，確認「動作練習」的四格示範、四拍跟練、教練口令試聽、耳機試音和音量調整都可用。測左右手、正手兩種站姿、正反手丁克、中文及數字口令、關閉口令、中途停止和切換背景。核對每 6 秒一次、共 5 次，沒有現場動作判讀或自動計次。
- [ ] 另到「拍攝指南」測試構圖檢查。只允許相機，確認不收音、不錄影，關閉或切到背景時停止預覽。
- [ ] 從練習影片選沒有修正提示的完整揮拍做對照。核對兩拍在拉拍及送拍各自依進度對齊，持拍手不同時對照路徑與肩髖圖會左右翻轉。換球種時不套用，固定教學參考與原判讀不變。另試手動清除、離開「動作練習」再開，確認無對照影像或座標留存。
- [ ] 拒絕相機、麥克風後用自備影片練習，測試 1 秒與 30 秒邊界、點選球員、取消選人、改選、鏡像還原、取消比對、單拍慢放、手腕路徑與肩髖圖定位、影片時間同步、修正提示及換片。主動加入訓練計畫後，核對本機與備份只多出練習文字及一般項目資料，不夾帶原片、量測值或手腕座標。
- [ ] 匯入練習影片後，核對正反手抽球拉拍時靠前的肩膀。測試直線丁克小幅輕推、發球自然轉髖。確認「轉身未判讀」不影響可辨識的手腕結果，同一拍有多項修正時統計只計第一項。
- [ ] 測試語音註記授權、拒絕、取消、切背景和關閉後的軌道釋放。語音分別以預設排除和明確勾選匯出，檢查檔案與還原結果。教練流程須覆蓋交付、到期、錯誤邀請碼、重複回覆及移除。測試檔案不可夾帶真實聯絡方式。

- [ ] 用含靜止、走動及擊球的原片測試[掃描](segment.md)、指定範圍、手動加入、拆分、合併與逐段選球種。確認批次中斷後保留已儲存的段落，標記落在分段邊界時只存一次。記錄長片耗時、裝置記憶體與背景中斷結果。
- [ ] 分別在有、無編碼支援的裝置檢查匯出選項及提示。實測勾選合計 90 秒、超時、取消、轉到背景、空間不足及接收端播放。核對選段順序、聲軌數為零、畫面含完整視野，沒有夾入未選區間。另檢查行動版分享後重啟清理[暫存檔](../src/reelFile.ts)。
- [ ] 以同一原片的重疊分析和不同片段核對[跨影片觀察](evidence.md)。確認重複合併、衝突排除、搭檔與未指定球員不計入本人，並測試保留原片時能定點回看、關閉後不丟評估草稿。回看不應自動填寫局數、十球或評級。

### Android／Google Play

- [ ] [原始資訊清單](../android/app/src/main/AndroidManifest.xml)宣告 `CAMERA`、`RECORD_AUDIO` 和 `MODIFY_AUDIO_SETTINGS`，未宣告 `INTERNET`。核對最終 AAB 的合併權限、拒絕後的行為及原生層網路活動。另行檢查裝置選檔器與使用者指定的分享目的地。

- [ ] 以發布者帳號確認名稱、應用程式 ID、版本代碼及簽署保管方式。新手機 App 的目標 API 依 [Google 目前要求](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en)為 Android 16（API 36）以上。驗證最終 AAB 的設定及各裝置安裝相容性。
- [ ] 以正式上傳金鑰簽署 release AAB，設定 [Play App Signing](https://developer.android.com/studio/publish/app-signing)。用 Play 測試軌安裝，檢查離線模型、檔案存取、分享及更新後舊資料。偵錯 APK 不作為送審成品。
- [ ] 以系統選擇器選取影片，檢查合併後的資訊清單，避免不必要的廣泛相簿權限。若要求 `READ_MEDIA_VIDEO` 等敏感權限，依[相片與影片存取政策](https://support.google.com/googleplay/android-developer/answer/16558241?hl=en)提供適切理由及申報。
- [ ] 按[送審項目](https://support.google.com/googleplay/android-developer/answer/9859455)完成支援信箱、目標使用者、廣告、內容分級、存取方式與資料安全。完成[健康 App 聲明](https://support.google.com/googleplay/android-developer/answer/14738291?hl=en)，依實際活動記錄與健身功能選項填答。
- [ ] [隱私政策](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en)需可公開讀取、無地區限制、免登入、非 PDF、不可由訪客編輯。確認 App 內有政策文字或連結，且商店資料有有效網址，說明聯絡、使用、保存與刪除流程。
- [ ] 若發布者為 2023 年 11 月 13 日後建立的個人帳號，依[封閉測試規定](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)至少 12 名測試者連續加入 14 天，再申請正式發布權限。應保留實際回饋和修正紀錄，達到天數不等同獲准。

### iPhone、iPad／Apple App Store

- [ ] 在發布者 Apple Developer 團隊建立 App ID 和 App Store Connect 紀錄，確認簽章與描述檔、版號和建置編號。依 [Apple 上傳條件](https://developer.apple.com/support/upcoming-requirements/)使用 Xcode 26 或更新版本，以 iOS／iPadOS 26 或更新 SDK 建置，另核對部署目標與相依套件。
- [ ] 檢查相機、相簿及麥克風每項使用說明和實際觸發時機，測試拒絕後改用選檔。確認 `PrivacyInfo.xcprivacy` 和相依套件確實打進 Archive，並逐項檢查[必要 API 理由](https://developer.apple.com/documentation/technotes/tn3183-adding-required-reason-api-entries-to-your-privacy-manifest)及[第三方 SDK 要求](https://developer.apple.com/support/third-party-SDK-requirements/)。
- [ ] 在 macOS 封存、驗證、上傳候選版本。以 [TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/)在實際 iPhone、iPad 驗證檔案存取、骨架運算、記憶體、背景中斷、分享及橫直切換。
- [ ] 完成 App 隱私標籤、年齡分級問卷、[出口合規資訊](https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance/)、有效支援及隱私網址、審查聯絡資料。依[審查準則](https://developer.apple.com/app-store/review/guidelines/)檢查成品完整度、功能、截圖與帳號存取說明。

### Windows／Microsoft Store

- [ ] 依[桌面程式](../desktop/main.cjs)核對只有獲得焦點的可信任本機主畫面能要求單一相機或麥克風權限。驗證提示預設取消，只有選「允許這一次」才可啟動。另測外部頁面、嵌入頁面、失去焦點及混合媒體請求被拒。

- [ ] 依[傳統 EXE 提交表](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/create-app-submission)在 Partner Center 保留名稱，核對公司資料、分類、支援語言、發行市場、價格、[隱私與支援資訊](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/support-info)及 [IARC 年齡問卷](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/age-ratings)。
- [ ] 本表以 x64 NSIS EXE 為路線。依[套件要求](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/app-package-requirements)，確認安裝程式及所有隨附 PE 檔案都有符合 Microsoft 信任鏈的有效簽章，安裝時不另下載元件。逐一檢查 EXE、DLL 等檔案及解除安裝程式。
- [ ] 用乾淨的一般使用者帳號驗證靜默安裝。先測試 NSIS 的 `/S` 參數，確認無安裝互動視窗、可啟動、開始功能表和已安裝程式資訊正確、能升級和正常移除。確認個人資料保留與清除行為，記錄在支援文件。詳見[認證測試](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/app-certification-process)。
- [ ] 簽署完成後才固定位元內容與雜湊，提供含版本號且可直接下載的 HTTPS 網址。送出後保持檔案不變，新版使用新網址。填妥架構、語言、安裝參數、測試說明與素材。若選 MSIX，依[專案封裝說明](windows.md)及[MSIX 專用流程](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/create-app-submission?pivots=store-installer-msix)使用正式識別資料建立候選包。本機預覽包不可直接送審。

### 共用發布紀錄

每平台各留一份紀錄，列出版本、建置日期、發布者、最終安裝檔雜湊或商店建置編號、簽章驗證、測試裝置、測試結果、已知限制及商店回覆。封存版和受測版應一致。尚未完成的欄位保持未勾選，避免把預備文案誤當成上架證明。
