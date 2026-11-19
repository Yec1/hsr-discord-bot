# 角色卡與評分權重自動同步

UID（Enka）與全角色（HoYoLAB）共用 Fribbels 預設角色權重。分數、金色有效屬性、有效副詞條與命中統計使用同一份不可變快照；有效副詞條是權重大於 0 的項目。計分仍採原有主詞條 40%、副詞條 60% 及評級門檻，因此不等同 Fribbels 網站的分數或模擬戰鬥評分，也不是官方評分。

## 自動更新

`scoringProfiles.ts` 在評分器啟動 5 秒後檢查一次，之後每 6 小時檢查 GitHub 的 `fribbels/hsr-optimizer` 主分支。先取得 commit SHA，再以該 SHA 下載目錄、遊戲角色清單、常數與角色評分設定，確保一批資料來自同一版本。下載併發上限 6；同一程序的並行更新合併為一次，下載時仍可查詢上一份資料。

`fribbelsScoring.ts` 使用 TypeScript AST 讀取資料字面值，不 import、eval 或執行上游程式。只接受角色目錄明確標記 `unreleased: false` 的角色。這是上游發布狀態，不宣稱另經官方驗證。新角色不需要本地 ID 清單；上游新角色、權重變更和固定值縮放常數皆可自動匯入。主角男女 ID 各自保留；遊戲基礎 ID 預設使用上游最新已推出的 `bN` 強化版本，明確的強化版本 ID 也保留。

一批資料必須通過欄位、詞條、數值、角色完整性、正規化上限與內容雜湊驗證才會套用；若角色消失、格式不支援、斷線、限流或寫入失敗，整批保留上一份快照並記錄錯誤。每次成功套用記錄 commit、角色數及變更數。來源未變或角色資料未變時不重寫快取。無快照且下載失敗時暫不評分，不猜通用權重；查詢造成的失敗重試至少間隔一分鐘。

執行期快取位於 `data/relic-scoring.json`，以同目錄暫存檔與原子 rename 寫入；重啟可恢復。隨程式附帶的 `src/assets/data/scoringProfiles.json` 是完整產生的離線快照，不再是手動真珠覆寫。兩份有效快照以產生時間較新者為準；壞掉的快取不會刪除，改用可用快照。原 `score.json` 不再載入或更新，手動 `effectiveStats.json` 清單已移除。

目前附帶快照涵蓋專案的 98 個遊戲角色 ID，另保留 10 個強化版本 ID。新角色可用時間仍取決於 Fribbels 上游更新；上游若改變程式結構，解析器會拒絕套用，需維護轉接器。

發行時可重新產生離線快照（平常運作不需執行）：

```sh
npx tsx src/scripts/refreshScoringProfiles.ts
```

## 權重轉換與相容性

- 每個部位推薦的主詞條權重為 1，未推薦為 0；頭、手固定生命與攻擊為 1。依 Fribbels 的慣例，空的部位推薦清單表示該部位所有合法主詞條均可接受。
- 副詞條採上游 `stats`；固定生命／攻擊／防禦使用對應百分比權重乘上上游 `FLAT_STAT_SCALING`，目前係數 0.4。
- 對每個部位列舉推薦主詞條，排除同名副詞條後取四條最佳初始詞條，另加五次最佳強化，皆按最高檔 1.2 計算。六部位最高值的平均作為 `max`。例如真珠防禦 1、速度 1、固定防禦 0.4、抗性 0.5，`max = 9.08`。
- 快照保留来源 commit、產生時間、角色來源 ID／路徑、每角色權重雜湊和完整快照雜湊。評分結果附帶使用的角色雜湊及有效詞條分析，渲染器沿用該分析，避免同步途中混用權重。
- 採上游預設玩法，不依隊伍、光錐、星魂或戰鬥門檻重新最佳化；未顯示規劃／來源字樣。
- 依使用者決定，排行榜完整保留原紀錄及「只更新更高分」規則，不清空、不封存、不重算。舊分數可能與新權重混用，這是已接受的相容性限制。

來源：[Fribbels 角色設定](https://github.com/fribbels/hsr-optimizer/tree/main/src/lib/conditionals/character)、[固定值縮放](https://github.com/fribbels/hsr-optimizer/blob/main/src/lib/relics/scoring/scoringConstants.ts)。匯入資料與測試摘錄的授權見 [MIT license](third-party/fribbels-LICENSE.md)。

## 次數與畫面

有效副詞條命中數包含初始詞條與後續強化；數值下方每一段短條只代表一次後續強化，零次不畫，最多五段。

優先保留 Enka 的 `count`、`step` 及精確 `_flat` 數值。舊資料的 `times` 只有在沒有 `step` 時才作為次數；檔位總和不是強化次數。`relicRolls.json` 保存 2–5 星的遊戲詞條基值與檔位增量，解析器列舉 `(rolls, step)`，並用遺器等級、目前詞條數、合法起始詞條數約束整件裝備。資料表由既有 StarRailRes 快照取出；五星固定值保留原計分器使用的完整精度。

比對 HoYoLAB 顯示值時保留截斷區間，例如速度 7 代表 `[7, 8)`；Enka 原始值獨立標記為精確值，不從已四捨五入的顯示字串反推。唯一解補齊次數與檔位；多解保留候選，以整件最低 SRS 副詞條分數選解，同分依總次數、總檔位及列舉順序穩定排序。原理參考 [HSR-Data 數值表](https://github.com/kel-z/HSR-Data/blob/main/output/relic_roll_vals.json)與 [Fribbels 整件遺器約束](https://github.com/fribbels/hsr-optimizer/blob/main/src/lib/relics/relicRollGrader.ts)，未引入其套件或複製實作。

同一份解析結果供評分、有效詞條統計與強化條使用。多解評分顯示 `≈`；無合法解的次數顯示 `?`、不繪製猜測的強化條，整個角色不產生部分評分或更新排行榜。有精確資料的 UID 不降低精度，因此少數無法唯一反推的全角色分數仍可能不同。

畫面維持 1920×1080、遺器卡片 335×220。強化條為 14×3px、間距 3px；主詞條固定 22px，副詞條固定 20px，遺器大圖置於左上，星級在圖片底部置中；圖片右側的主詞條名稱與靠右數值同一行對齊，位於等級正上方；等級與評分放在圖片右下方。主詞條使用固定短名稱避免縮字，副詞條保留卡片完整寬度。技能區恢復原有圖示、名稱、等級與行跡的排版。來源註記與「全角色可能比 UID 低」提示已移除。缺少資料僅顯示中性的資料待補訊息。

評分器會複製輸入，不將解析出的欄位回寫至原始角色。同步完成後立即供後續查詢使用，不需重啟。

## 驗證與預覽

```sh
npm run build
npx jest --config jest.config.cjs --runInBand tests/scoringSync.test.ts tests/relicRolls.test.ts tests/relicScoring.test.ts tests/effectiveStats.test.ts tests/relicEnhancementCount.test.ts tests/profileLayout.test.ts tests/profileRendering.test.ts tests/enkaAdapter.test.ts tests/profileSignature.test.ts tests/profileSkills.test.ts tests/profileCharacters.test.ts
PROFILE_PREVIEW_DIR=previews/profile npx jest --config jest.config.cjs --runInBand tests/profileRendering.test.ts
```

預覽用合成資料重現真珠的截圖數值，UID 為測試值；多屬性案例刻意增加屬性以驗證邊界，不代表實際配裝。測試直接呼叫正式渲染器，隔離帳號、資料庫、網路及評分更新，不啟動 Discord Bot。

`previews/profile/assets` 可放入與 StarRailRes URL 路徑相同的公開圖片，用於預覽；未提供圖片時離線測試使用透明佔位圖。輸出含原始 1920×1080 WebP 與 1280×720 PNG。
