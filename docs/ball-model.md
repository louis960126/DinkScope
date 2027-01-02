# DS-Ball-1 單打暫停找球

## 操作與使用限制

在「整場比賽分析」選擇影片，把賽制改為「單打」並開啟「AI 找球」。也可以在完整分析已判為單打後，連結原片回看。請讓固定鏡頭拍到主要球場，並用黃綠色球。第一個解碼畫面用來排除背景。暫停或移動時間軸後，青色虛線圈代表可能的球心。已經有球路標記時優先保留，關掉球路圖層會一併隱藏提示。

這是 DinkScope 1.4.0 build 5 的本機試用功能。全程不需連線。提示不儲存、不影響原有球路、揮拍、勝負、估速、等級或計分。未啟用雙打補點，舊的[發球端模型試驗](serve-model.md)仍獨立進行。畫面含白球、靜止球、多顆球、轉播插畫、黃色鞋子、晃動、選手遮擋或低解析度時容易漏球或誤認。跨段剪輯會削弱背景比對。未顯示提示不代表無球。

## 模型與資料分組

模型以 640 像素長邊進行 8 鄰域連通區搜尋，選取小型黃綠色與淡色候選區。每區提取 39 個特徵，包含長寬、填充率、亮度、色差、偏心距離及兩圈周圍對比。沒有輸入比分、姓名、場館或絕對座標。以 scikit-learn 的 HistGradientBoostingClassifier 訓練 85 棵最大深度 4 的樹，學習率 0.105，正樣本權重 4，種子 42。手機執行同一份 TypeScript 特徵程式及匯出的決策樹，不需 Python 或外部 API。參見 [模型署名與資料授權](../models/ball-notice.txt)。

| 用途 | 樣本與處理 |
| --- | --- |
| 擬合 | [Kai Lucks 資料集 v1](https://www.kaggle.com/datasets/kailucks/pickleball-full-data-imgs/versions/1) 中 [Roboflow v6](https://universe.roboflow.com/pickleball-wavrj/auto_label_yolo_s/dataset/6) 的 3、4、7、8、12 組。去除空標和異常框，重複球心去重，只留一個合格球心的影格，分別為 1,932、1,313、1,014、853、2,289 格。這些是弱標註，含特寫、插播及持球。重複插播的 3、8、12 都在訓練側。 |
| 補充擬合 | [kevith mannage 的 MalabeCourt v2](https://www.kaggle.com/datasets/kevithmannage/malabecourt-pickleball)。同一室內場地的兩人對打練習，多段合計 144 格，以顏色找候選後目視核對，只選可辨認球心。沒有正式程度資料。 |
| 校準 | 另留第 9 組 1,202 格。這組用來改進淡色球候選與選門檻。原本規劃的 30% 命中下限未達，調整為 15% 並要求有標記者精確率至少 97.5%。以 0.25 為間距選到原始分數 3.5。這是開發校準結果，255 正確、4 誤標、943 漏標。 |
| 稀疏雙打核對 | 第 11 組共 883 張，分 100 份抽查，避開先前看到參考框的畫面。獨立複核出 94 個可辨球心，含 9 格回放特寫。單格模型 9 正確、1 誤標、84 漏標。因缺少連續影片，不作原追蹤對照。 |

共 7,545 格參與擬合。距離參考球心最近且不超過 5 像素的候選為正，超過 12 像素的為負。沒有合格候選的影格不補造正例。合計 5,494 個正例與 876,534 個負例。權重檔為 [ballWeights.json](../src/ballWeights.json)，SHA-256 為 `8aa09e23fe1fd84726900dc1e5a08dd71e4bc90660f8a681af9da6a9461878b6`。

## 比較方式

基準為 1.3.0 的 createBallTracker 和原回看規則。取目標時間加 28 毫秒以前的最後一點，只沿用不足 95 毫秒的點。兩種方法使用同一張影格與同一個原始球路結果。沒有原始點才加入模型提示。這不會修正原本已標錯的球。標記中距離球心不超過長邊 1.25%（640 像素的 8 像素）的算命中。分母只收有參考球心的畫面。人工核對由獨立檢視流程逐張確認，並非多名教練的共識標註。

- **球心命中率** 為正確格數除以可評格數，漏標及誤標都算失敗。
- **標記精確率** 為正確格數除以可評格中有標記的格數。球心不明時另外記錄有無顯示標記，不視為明確有球或無球，無法據此估計整場誤報率。
- **單打來源** 採 [nduongctu 的 P2 v3](https://www.kaggle.com/datasets/nduongctu/pickleball-p2)，Haworth 對 Frazier 的同一場男單。先看 test-m1-r1、train-m1-r1、train-m2-r2，發現誤認固定物件後要求候選中心 3×3 鄰域和第一格的平均通道絕對差至少 22。這是開發比較，原本合併後 1,939 正確、323 誤標，修正後 1,941 正確、264 誤標。
- **保留三段** train-m3-r1、train-m4-r1、val-m1-r2 共 3,455 格，均未擬合或選門檻。六段皆提供同一主鏡四角。分段重置狀態，段內有同機位剪接。原始時間未知，假設每秒 30 格。1920×1080 左上角 705×190 遮住比分，46 格球心在遮罩內而排除，另 852 格無球心。餘 2,557 格的命中率由 59.0% 升至 77.4%，精確率由 85.1% 升至 88.2%。誤標同為 265 格，未定格出現標記由 194 增至 202。用未遮罩版本再次測試同三段，2,603 格中原為 1,583 格正確，開啟後為 2,042 格正確，誤標同為 253 格。兩次比較不可相加。
- **跨場地單打** 另用[亞洲公開賽單打](https://archive.org/details/full-ly-hoa-ng-nam-vs-phu-c-huy-nh-asia-open-pickleball-championship-2026)的舊版遮罩片，已用於其他功能開發。用既有四角、640×360、30 fps，從第 458 格起每 915 格檢查一次，共 100 格。先固定預測，再對照獨立標記的可見球。大量全黑畫面及未判定影格保留於抽樣。預測檔 SHA-256 為 `90accc024d6fcbfd7f69e827be95d81ec4f9c951d29da0340b90c308f526bdc0`。
- **其他影片** 每個取樣中心前後各取 18 格，以每秒至多 30 格的局部片段比較。雙打不指定球場四角。這是控制輸入的追蹤器檢查，完整 App 的解碼、定位與長段串接會有差異。模型與追蹤器用同一張解碼影像，分別縮至長邊 640 與最長 1,280。畫面包含手持球及死球。來源與取樣方式相異，請勿據此比較程度。

亞洲公開賽單打的 100 格中有 65 格全黑、19 格未能確定球心。其餘 16 格中原追蹤標對 2 格，合併後標對 3 格，兩者均無誤標。低解析度下仍漏掉 13 格。這組很小，無法估計其他場館的實際改善幅度。

| 雙打評估來源 | 總抽樣／可評 | 原正確 → 提示後 | 原誤標 → 提示後 |
| --- | ---: | ---: | ---: |
| [室內直式，Vinod Polinati](https://www.kaggle.com/datasets/vinodpolinati/pickleball-statslane)，2 到 248 秒每兩秒 | 124／87 | 77 → 79 | 4 → 4 |
| [Fiesta Days 男雙 4.0，Spanish Fork Channel 17](https://archive.org/details/sf17ut-Mens_4.0_Pickleball_Tournament_Fiesta_Days_Heat_Seeker_July_13_2019)，28 到 146 秒每兩秒 | 60／31 | 18 → 18 | 5 → 7 |
| [Tustin 雙打 3.5，Steve Belmonte](https://archive.org/details/youtube-psgZSb53Fi0)，每 40 秒 16 格另加 44 格偏向可辨認近端球 | 60／44 | 0 → 2 | 0 → 1 |
| [Marne Week，Dean Johnson](https://www.dvidshub.net/video/944593/marne-week-2024-pickleball-b-roll-3rd-cab-vs-92-eng-bn)，喬治亞州 | 54／42 | 32 → 32 | 4 → 6 |
| [Tropic Lightning，Tayshawn Hutcherson](https://www.dvidshub.net/video/1032572/tropic-lightning-week-pickleball-tournament)，夏威夷 | 54／43 | 36 → 37 | 5 → 5 |

兩組 DVIDS 影片各取三段，每 24 格取一次，每段 18 個樣本，起始格依序為 540、1392、2400 與 600、1320、1920。遵守 [DVIDS 使用條件](https://www.dvidshub.net/about/copyright)，沒有任何政府機關背書。3.5 和 4.0 僅為標題或賽事組別，其餘雙打不推測程度。這五組合計 247 格可評，新增 5 格正確也新增 5 格誤標，故不啟用雙打提示。所有影像只供本機研究。資料集授權不能代替轉播、肖像、商標與參賽同意的個別核查，商用前須取得適當權利或改用自有授權資料重訓。

## 驗證與重跑

- 直接執行 `node scripts/ball-summary.mjs` 可由[逐格狀態](ball-checks.csv)核對[統計](ball-results.json)與權重雜湊，產生離線報告及 CSV。T、F、M 分別代表正確、誤標、漏標。U 為未定、U+ 為未定但有標記。CSV 的 probe 在 PPA 為資料夾及影格，d11 為原影格編號，其他為零起算的取樣序號。
- 完整重訓需另備原始研究影片、標註及訓練清單。這些素材未隨原始碼提供。使用 Python 3.12、NumPy 2.3.5、SciPy 1.16.2、OpenCV 4.12、scikit-learn 1.7.2、OMP_NUM_THREADS=2 及專案 Node 相依套件。執行 `python scripts/ball-prep.py .work/corpus/single-fit.json` 和 `python scripts/ball-fit.py`，後者會重寫權重。擬合與校準不讀測試組。
- 在 `.work/corpus` 準備各組本機媒體及標註後，執行 `python scripts/ball-compare.py ppa ppa2 ppa2full aopc doubles fiesta40 tustin35 944593 1032572 d11`，再以相同參數執行 `scripts/ball-report.py`。核對輸出 checks.csv 和 result.json。媒體、完整標註與私有建置環境沒有隨包重發。
- 測試用 train-m1-r1 前 200 格以 30 fps 轉成 H.264 MP4，左上遮罩相同。Chrome 及 Windows 安裝包逐四格取樣，50 格中 49 格可評，不先跑原追蹤，27 正確、22 漏標、0 誤標。Android 16 模擬器單打和雙打各九次跳轉，六個不同時間，顯示影格均正確。單打三個不同時間出現提示，誤差低於原始 1920 寬的 4 像素。雙打不顯示。模擬器無法代表所有手機，iOS 僅同步專案。
