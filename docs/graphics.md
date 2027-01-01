# DinkScope｜商店圖像

繁中商店頁使用下列五個 PNG。畫面沿用首頁的球員主視覺與標誌，將品牌名及用途排在球員周圍。球員身上的線條是首頁的關節示意，沒有測量讀值。這組圖供商店宣傳使用，另附實際操作截圖，仍需依[上架清單](store.md)準備最終商店版本。

![DinkScope 匹克球動作分析橫幅](../art/store/google-play-feature-zh-TW.png)

| 後台素材欄位 | 檔案 | 像素 | PNG 色彩 |
| --- | --- | --- | --- |
| Google Play · Feature graphic | [繁中橫幅](../art/store/google-play-feature-zh-TW.png) | 1024 × 500 | 24 位元 RGB，無透明通道 |
| Google Play · App icon | [應用程式圖示](../art/store/google-play-icon.png) | 512 × 512 | 32 位元 RGBA |
| Microsoft Store · 2:3 Poster art | [繁中直式海報](../art/store/microsoft-store-poster-zh-TW.png) | 720 × 1080 | 24 位元 RGB |
| Microsoft Store · 1:1 Box art | [繁中方形封面](../art/store/microsoft-store-box-zh-TW.png) | 1080 × 1080 | 24 位元 RGB |
| Microsoft Store · 1:1 App tile icon | [應用程式圖示](../art/store/microsoft-store-tile.png) | 300 × 300 | 32 位元 RGBA |

## 選擇正確欄位

- Google Play 的主視覺與圖示分開上傳。圖示保留完整正方形、不透明底色及 Alpha 通道，交由商店套用圓角與陰影。詳見 [Google Play 預覽素材](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)及[圖示設計規格](https://developer.android.com/distribute/google-play/resources/icon-design-specifications)。
- Microsoft Store 依安裝程式提交方式顯示不同欄位。[MSI／EXE 商品頁](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/screenshots-and-images)列出方形封面及建議直式海報。[MSIX 商品頁](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/screenshots-and-images)中一般應用程式優先使用 300 × 300 的圖示。只有後台顯示對應欄位時才加上封面及海報。兩張封面的文字、球員面部、球與拍面都在上方三分之二內，預留底部給商店覆蓋資訊。
- 截圖位置請使用對應平台的實際操作畫面。正式提交前，確認保留名稱及品牌授權，並在各後台預覽縮圖、裁切和文字覆蓋。

## 實際介面截圖

- [Android 16 模擬器](../art/store/android) 共四張 1080 × 1920 PNG，含首頁、拍攝指南、評估頁和專項練習。以 APK 操作，未加入外部測試影片。
- [Windows x64 桌面版](../art/store/windows) 共四張 1698 × 1113 PNG，含首頁、拍攝指南、分級和訓練計畫。使用專用測試資料夾，畫面沒有使用者資料。
- 截圖是未上傳的候選素材。另需從實際 Apple 組建擷取 iPhone、iPad 的介面。要展示原片分析，請另取得商店宣傳用的球員影像同意。

## 來源與重建

使用專案既有的 [球員圖](../art/player.png)、[原始圖像提示文字](../art/prompt.txt)與 [SVG 標誌](../public/mark.svg)。球員圖為專案先前以內建圖像工具製作的主視覺。橫幅、海報、封面及圖示皆由[排版腳本](../scripts/store-graphics.mjs)使用本機 Playwright 與 HTML、CSS、SVG 排版，以 Sharp 編碼最終 PNG。未新增生成式影像或引入外部字型與測試影片。

在已安裝專案依賴、Chrome 與繁中文字型的環境，於專案根目錄執行 `node scripts/store-graphics.mjs` 即可重建。腳本只寫入 `art/store/` 的上述五張 PNG 及[檢查清單](../art/store/manifest.json)。若需使用已安裝的 Edge，將 `BROWSER_CHANNEL` 設成 `msedge`。變更字型、瀏覽器或來源圖後需重新目視確認版面與中文字形。

## 驗收紀錄

腳本核對尺寸、色彩通道、位元深度、檔案大小及標題位置。對比檢查暫時隱藏文字，以標題區內最亮的背景像素與最暗的標題填色計算保守下限。此次 Google 橫幅為 11.31:1、直式海報為 7.95:1、方形封面為 7.62:1。Chrome 159 下以相同設定連續建立兩次，五份 PNG 的 SHA-256 均一致。素材已在本機檢視，尚未經商店後台驗收。
