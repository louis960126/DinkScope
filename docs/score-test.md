# DinkScope 1.2.0 完整轉播計分盲測

2026 年 12 月 20 日。這是同一賽事、同一轉播布局的兩場開發測試。兩場都先去掉畫面比分與場邊計分屏，移除聲音，再從頭到尾跑一次。**App 原有的追球流程無法在這兩支影片自動完成計分。** 加入人工核對後，五局終場比分都與官方相同，仍有兩個回合的勝方判反。

## 檢查 1.2.0 測試結果

下列 HTML、CSV 和 JSON 是舊版測試產物，未隨 GitHub 試用版提供。可直接查看本頁的截圖與統計。若已另備這些檔案，可依下列步驟檢查。

- 開啟 `DinkScope-1.2.0-score-test.html`。切換單雙打、點球格，或只顯示錯誤及未配對。開啟時預選雙打第 6 球。除非點選來源連結，整份報告可離線使用。
- `DinkScope-1.2.0-score-test.csv` 每列是一個官方回合。站位法欄位按時間配對。人工盲審各欄依局內順序排列，另有「時間配對」欄，超窗者不計入主指標。官方參考秒數是原片的目測時間。未知或缺測的比分留空。
- 在 App 的「球員管理 → 從球員備份還原」匯入 `DinkScope-1.2.0-score-example.json`，會新增一位「官方計分核對」球員。從紀錄庫開啟單打或雙打，展開「比賽計分」。兩場的追蹤來自遮罩版，勝方採官方紀錄，供測試計分、回看及更正。備份不含比賽影像，且只能連結對應的遮罩影片。本機測試原片和遮罩片均未打包。

### Android 16 模擬器實測

用 Android 系統檔案選擇器匯入兩場核對範例，在紀錄庫逐一開啟，核對勝方、局數與每局分數。下圖為 App 的官方紀錄重算結果。此處沒有使用手機重新掃描轉播。若另有對應的遮罩影片，可用「連結原片回看」分別選取 `.work/blind/s.mp4` 和 `.work/blind/d.mp4`。

| 單打 | 雙打 |
| --- | --- |
| [![單打三局](score-audit/android-singles.png)](score-audit/android-singles.png) | [![雙打兩局](score-audit/android-doubles.png)](score-audit/android-doubles.png) |

## 場次與來源

A 固定代表開場近端，B 固定代表開場遠端。局分按 A、B 順序排列。賽事為 2026 Fitgon Asian Open Pickleball Championship。依[賽事規程](https://my.baseline.live/tournaments/6a815a5e-aa6d-4f0c-a76c-538194812a97/information)和[賽事報導](https://www.vietnam.vn/en/giai-pickleball-chau-a-mo-rong-2026-tranh-cup-fitgon-tai-tp-ho-chi-minh-chinh-thuc-khoi-tranh)，採傳統發球得分、三局兩勝，先得 11 分即勝，10 平不加分。決勝局先得 6 分時換邊。

| 場次及原片 | 開場 A | 開場 B | 首發 | 官方局分 | 回合 |
| --- | --- | --- | --- | --- | --- |
| [單打 50 分 51 秒](https://archive.org/details/full-ly-hoa-ng-nam-vs-phu-c-huy-nh-asia-open-pickleball-championship-2026) | Phúc Huỳnh | Lý Hoàng Nam | A | [11–5、1–11、5–11](https://ph.baseline.live/matches/63051df7-d04e-42d2-9ead-917bc249f080) | 34、24、43 |
| [雙打 41 分 16 秒](https://archive.org/details/full-ly-hoa-ng-nam-nick-khampi-vs-quang-duo-ng-harsh-asia-open-pickleball-championship-2026) | Lý Hoàng Nam、Nicholas Khamphi | Quang Duong、Harsh Rajesh Mehta | B | [4–11、6–11](https://my.baseline.live/matches/30770d5a-649e-42cb-ac24-5999c9cdd536) | 35、31 |

獨立核對使用 Baseline 的逐球紀錄、原片與轉播計分畫面。轉播有時延誤、誤標或省略發球，時鐘也有不固定的偏移。勝方、比分和發球次序採賽事紀錄。原片發球時刻為視覺標記，切鏡時用最接近的可見時刻，精度不等於影片幀率。可讀取[單打核對表](score-audit/singles-reference.json)與[雙打核對表](score-audit/doubles-reference.json)。

## 判讀與計分分開驗證

| 方法 | 場次 | 配對／官方回合 | 已判勝方 | 勝方正確 | 當時局別及比分正確 |
| --- | --- | ---: | ---: | ---: | ---: |
| App 原有追球 | 單打 | 0／101 | 0 | 無法計算 | 無法計算 |
| App 原有追球 | 雙打 | 0／66 | 0 | 無法計算 | 無法計算 |
| 實驗站位法 | 單打 | 99／101 | 99 | 94 | 39 |
| 實驗站位法 | 雙打 | 64／66 | 23 | 23 | 5 |
| 人工盲審，依時間 | 單打 | 101／101 | 101 | 101 | 101 |
| 人工盲審，依時間 | 雙打 | 62／66 | 62 | 60 | 61 |
| 人工盲審，另依順序 | 雙打 | 66／66 | 66 | 64 | 65 |

已判勝方及正確筆數僅列可配對者。實驗方法不在 App 內執行。若要比對累計比分，先依完整預測序列計分，保留多計的回合和停算處，再做時間匹配。不得只計算與官方對到的回合，也不從正式局分重設中間狀態。

### 追球與站位法

- [追球測試](../tests/score-blind.mjs)以 Chrome 本機環境執行 App 的解碼、姿勢、球員、球跡及交換判讀模組。手動設定四角及單雙打，按每秒 6 幀取姿勢、每秒 30 幀處理球路。姿勢可分工作頁運算，球員身分和球路依全片順序銜接。行動裝置上的操作速度未在此量測。
- 單打取得 269 個球跡點、1 個擊球候選，雙打 375 個球跡點、12 個擊球候選，其中 3 拍可歸屬球員。沒有形成可判勝負的交換，因此無法從此資料得出模型判對率。
- [站位實驗](../scripts/observe-serves.py)只讀遮罩影片及主鏡時間範圍，事先標好局間及換邊時間。在本場地以開頭約 0.7 秒的球員位置判別發球隊。單打檢查近端底線中央，雙打檢查近端非截擊區線附近是否有接發球搭檔。假設一次主鏡片段代表一次發球。這些區域與門檻依這兩場設計，未用另一場地做獨立驗證。
- 單打多算 3 段、漏 2 球。99 筆配對的發球隊皆正確，但前後相鄰關係出錯，讓第 40、55、75、79、80 球勝方判反。第 40 球後工作人員出現在場上，造成第一次累計偏差。第三局停在 6–7，無法完賽。
- 雙打多算 4 段、漏 2 球。64 筆配對有 63 筆發球隊正確。只看隊伍無法確定同隊換發時刻，41 筆配對回合保留未知。第 6 筆起計分中斷，後續雖可局部判讀，仍不擅自延伸比分。

### 人工盲審

人工只看無聲遮罩片，辨認球衣、換端、發球位置，拆分連續發球，排除走動和重複片段。單打第 74 段的發球被切走，依前後發球區推測。雙打先辨認四位發球者，7 球可直接觀察到勝方，其他球參考下一球發球者。這是賽後分析，需要後續畫面。不是即時判線。

[推算腳本](../scripts/score-predict.mjs)利用發球得分規則。單打本球勝方是下一球發球隊。雙打若改由搭檔發球，上一球接發方獲勝。同一人續發才是發球方得分。若換隊發球，上一球由接發方贏。看不到下一球且已到局末時，假定最後可見回合由發球隊勝出。這項假設會受剪輯、漏球和重打影響。

- 時間配對只用同局、順序與時間，不看比分或勝方。一對一優先最大化匹配筆數，再最小化時間差。參考時刻必須落在候選起點前 3 秒至終點後 2 秒間。雙打人工發球標記為單一時刻。兩場合計 163 球配對，161 球勝方一致，2 球判反，4 球超窗。
- 雙打第 7 球發球被重播蓋住。將 Lý Hoàng Nam 誤作剛才發球的 Nicholas Khamphi，使第 6 球誤加 1 分，預測第 7 球時又漏加 1 分。正確進程是第 6 球 B 贏，A 改為二發，仍為 0–0。第 7 球 A 贏才到 1–0。
- 事後重看原片，雙打第 23、40、41、47 球的參考時間分別為 699.5、1330、1353.5、1549 秒，實際發球約在 697.4、1333.3、1366.9、1558.1 秒。準備、站位及接球被當成出拍時刻。這四筆不改原始標記。因為人工盲審和官方的各局回合數剛好相同，另以局內順序核對，合計 165／167 球勝方正確、166／167 球累計比分正確，五局局末皆一致。

### 規則重算

以[計分引擎](../src/matchScore.ts)逐次套用官方勝方，只提供開局設定及回合時間與勝方。開局 A 在近端，首發單打 A、雙打 B。每球先核對局別、近端、發球隊、發球序、球前與球後比分，再檢查局分和全場勝方。單打 101 球及雙打 66 球全數一致。共有 76 次得分、74 次換隊發球及 17 次換同隊第二發。這一項檢查計分邏輯，不能推估影像辨識能力。

## 遮罩與預測封存

原片為 Internet Archive 上的 854 × 480、60 fps 的 .ia.mp4。轉為 640 × 360、30 fps，保留原時間軸。覆蓋左上 208 × 86 像素、場邊屏幕及部分邊緣，以球場顏色、底線和中線篩選主鏡，其他片段輸出黑畫面，另遮掉開場、局間和賽末圖卡。編碼後逐幀檢查角標內部 x 25–189、y 16–76，最高通道值皆為 0。此驗證只涵蓋指定區域，其他區域採版面遮罩與觀察核對。重播或回合漏失仍可能發生。

| 場次 | 原始幀 | 遮罩版檢查幀 | 保留主鏡幀 | 保留比例 |
| --- | ---: | ---: | ---: | ---: |
| 單打 | 183,077 | 91,539 | 29,705 | 32.5% |
| 雙打 | 148,550 | 74,275 | 22,001 | 29.6% |

[單打預測](score-audit/singles-predictions.json)及[雙打預測](score-audit/doubles-predictions.json)與程式版本在讀取核對表前完成[校驗清單](score-audit/lock.sha256)，其 SHA-256 是 `d8147410e34277abec990b530dac101e2017f8347048516700de773b10d8199f`。各預測含原片、遮罩檔、追蹤結果的校驗值。雙打[發球觀察](score-audit/d-human.json)的段號從 0 起算，實驗站位法的片段編號從 1 起算。這些校驗值供核對檔案一致性，沒有外部時間戳認證。

## 重跑

以下是 1.2.0 的歷史測試流程。腳本會依[校驗清單](score-audit/lock.sha256)比對當時的程式檔。1.19.0 的 `src/matchSkill.ts` 等檔案已有變更，直接執行會在版本檢查時停止。只想查看結果，可直接開啟上方的單打與雙打預測資料。

若備有符合校驗清單的程式版本，請在專案根目錄安裝鎖定的相依套件並保留原始換行。核對封存資料不需要影片，最後一項測試需要 Chrome。

```powershell
New-Item -ItemType Directory -Force release
node --import tsx scripts/score-audit.mjs
node --import tsx scripts/score-report.mjs
node tests/score-report.mjs
```

若需重跑影像流程，另備上述原片及本機 Python 環境。本次使用 OpenCV 4.12、NumPy 2.3.5、imageio-ffmpeg 0.6.0。以下命令供全新測試目錄使用，執行前已完成 Web 建置及模型部署。不同解碼器、執行環境或模型產生的追蹤值可能不同。請將新結果與封存分開保留。

```powershell
New-Item -ItemType Directory -Force .work/blind
python scripts/mask-broadcast.py .work/source-a/full480.mp4 .work/blind/s.mp4 --hash 7c32bb90ff02020b939ccb4f5b4562cae6df0bc9 --blank "0-30.5,866-969,1668-1765"
python scripts/mask-broadcast.py .work/source-b/asia-double.mp4 .work/blind/d.mp4 --hash 01e0a8b3abbbf156b37199412027bcaf56aa2569 --blank "0-105,1121-1139,2385-2476"
node tests/score-blind.mjs s 5
node tests/score-blind.mjs d 5
python scripts/observe-serves.py s
python scripts/observe-serves.py d
Copy-Item -LiteralPath docs/score-audit/d-human.json -Destination .work/blind/d-human.json
node scripts/score-predict.mjs .work/predictions
```

後續優先改善主鏡切分、同隊換發球員的辨識，並讓使用者快速回看遮擋處。應以不同場地、轉播版面、解析度及定鏡另行盲測，保留未知與錯誤，避免只用最後比分評估。
