# 模擬躍遷

模擬抽卡使用獨立的引擎、卡池快照、SQLite 儲存和圖片渲染器。真實躍遷紀錄的匯入及統計仍使用原有流程。

## 使用及資料

- `/warp simulator` 可選單抽／十抽、目前或歷史卡池、素材齊全的預告卡池、標準／自訂模式及動畫。未指定卡池時仍選當期角色池，多目標卡池先選 UP 目標。
- `/warp simulator-setting` 管理自訂機率、非 UP 名單及常駐 300 抽獎勵。標準與自訂的保底、收藏及獎勵互相獨立。
- 新儲存位置是 `data/simulator.sqlite`。首次使用時只讀取舊 `json.sqlite` 的使用者 `sim` 欄位存為封存，模擬進度從零開始；不刪除或修改真實紀錄。
- 結算和結果在同一交易內保存。圖片失敗時提供已保存的文字結果，結果頁不顯示重新顯示按鈕。首次抽卡可透過指令關閉動畫；再抽一次／十次都會播放動畫，動畫不附說明文字，仍可跳過。
- 抽卡沒有冷卻。按下再抽會移除舊結果的按鈕，新結果顯示後可立即繼續，跳過動畫也不必等待原本的計時結束。同一組舊按鈕的重複點擊只結算一次，不另發忙碌提示。
- 軟保底為估計模型，並非官方公開的逐抽機率表。
- 開放條件按角色與專屬光錐逐組判斷：角色素材完成即可開角色池，角色池及光錐素材都完成才開光錐池；角色缺資料或素材時，該組兩池都不開，其他組照常開放。選單與抽卡結算（含再抽）使用相同檢查，已保存的結果仍可恢復。

## 結果圖

十抽位置以 2026-03-06 的 3840×2160 實機截圖逐格量測，再等比縮至 1920×1080；卡片為 480×251、旋轉 −13°。不把超寬螢幕截圖直接拉伸成 16:9。量測點及來源保留在 `tests/fixtures/simulator/result-layout.json`，測試會檢查十格可見邊角與實機量測點的距離均小於 4 px。

重複角色使用 94×94 的轉化道具框、2 px 細邊、右上圓角、底部數量及卡片下方「轉化」文字。星芒道具固定用金色底，不隨角色稀有度改成紫色；星魂按四／五星分色。十抽數量僅顯示數字，不加 `x`。是否顯示星魂及星芒數量只取自已保存的結算；首次獲得無轉化框，第 2～7 次持有有星魂，第 8 次起只有星芒（四星 20／五星 100）。單抽重複角色另外顯示星魂轉化與星芒獎勵兩個區塊。

位置與轉化顯示參考：

- [2026-03-06，16:9 十抽與四／五星重複獎勵](https://www.hoyolab.com/article/44077802)
- [2026-03-03，滿星魂後僅顯示星芒](https://www.hoyolab.com/article/44037248)
- [2026-02-14，中文「转化」標示](https://www.miyoushe.com/ys/article/73231319)
- [2025-11-10，單抽星魂與星芒區塊](https://www.hoyolab.com/article/42265196)

截圖僅作視覺參考，不將玩家 UID、帳號資料或分享按鈕移植至模擬結果。既有結果卡直接使用原始素材；缺少的角色卡仍以遊戲立繪／預覽圖裁切、元素圖示及原卡框組合，光錐使用現有光錐原圖。卡面補圖與遊戲原始結果卡貼圖尚有差異；位置及轉化區的量測不代表整張圖片逐像素相同。Discord 結果標題只顯示「版本 卡池名稱 UP角色／光錐」，自選池顯示所選目標。墊抽以不可點擊的按鈕顯示，例如角色 `19/90`、光錐 `19/80`；自訂模式使用結算時保存的硬保底。結果不顯示下次必為 UP 提示。

素材來源：

- [原模擬器](https://github.com/mikeli0623/star-rail-warp-sim)：背景、現有結果卡、玻璃框、星星等；逐檔來源及版本見 `src/assets/image/simulator/SOURCES.json`。
- [StarRailRes](https://github.com/Mar-7th/StarRailRes)：新增角色原圖、預覽圖、光錐及圖示；下載快取於 `data/simulator-assets`。
- 官方卡池日曆與 [HoYoWiki](https://wiki.hoyolab.com/pc/hsr/home)：新角色的屬性、命途、星級、預覽圖與完整立繪；不必等待第三方角色索引更新。光錐背包縮圖不當作抽卡原圖使用。
- [卡池資料上游](https://github.com/Mantan21/HSR-Warp-Simulator)：歷史卡池資料；授權見 `src/assets/data/simulator/UPSTREAM-LICENSE.txt`。

## 更新

Cluster 0 啟動後自動更新；平時每六小時及卡池邊界更新，並在開池前預抓預告卡池的素材。跨程序鎖避免重複更新。排程主動向官方卡池日曆查詢繁中、簡中與英文資料，不依賴有人執行 `/卡池`。第三方歷史卡池、資源庫或日期網站故障時，官方更新仍可獨立完成。更新失敗保留上一份快照，15 分鐘後重試；缺少單一新素材僅暫緩該卡池，其他卡池正常更新。

官方日曆需要已綁定帳號。用環境變數 `SIMULATOR_CALENDAR_USER_ID` 指定 Discord 使用者 ID，或在不入版控的 `data/simulator-settings.json` 設定 `calendarUserId`。每次刷新從既有帳號資料庫唯讀取得該使用者有效的綁定資料，Cookie 不複製到設定檔、卡池快取或日誌。帳號失效時保留卡池並重試，重新綁定後即可恢復。

一般角色／光錐新卡池沿用最新已知的機率、保底與非 UP 名單，套用官方 UP 與日期。前一版本已登場的四星加入下一版本的一般名單；本版本新增四星不提早加入一般名單。以 `inheritedFrom` 記錄沿用的版本；第三方完整名單後續到齊時會替換沿用名單。未知活動類型仍需新增規則，不能當成一般池。歷史版本不被新名單覆蓋，預告池資料及素材齊全後即可模擬，不需等待開始時間。

內建資料包含 4.6 預告。`meta.refresh` 記錄官方刷新時間、錯誤、待補原圖及下次重試時間；尚無完整原圖的物品以 `artworkPending` 標記。素材發布後，排程自動下載、解除標記。手動補充的歷史特殊池保留在 `supplements.ts`。

專屬光錐配對以穩定物品 ID 記錄於 `src/utilities/hsr/simulator/pairs.ts`，不以日曆排列或同一期其他角色推測。新增光錐時須補上配對；未登記配對的光錐池暫不開放，角色池可獨立開放。配對檢查要求同版本、同階段及相同類型（一般／合作）的對應角色池已就緒。

可手動執行同一更新流程，僅更新模擬器快取，不啟動 Discord：

```sh
node --import tsx src/scripts/simulator-refresh.ts
```

也可獨立執行 `node --import tsx src/scripts/simulator-updater.ts`。本機使用 PM2 的 `hsr-simulator-updater` 執行這個程序，因此卡池與素材排程可以先啟用，不必等待新版 Discord 指令部署。獨立更新器與 Cluster 0 共用更新時間與鎖，不會各自重複刷新。設定及快取都位於專案的 `data/`。

本機驗證（不啟動機器人、不寫入模擬使用者進度）：

```sh
npx tsc --noEmit
npx jest --config jest.config.cjs --runInBand tests/simulatorCard.test.ts tests/simulator.test.ts tests/simulatorUpdate.test.ts
node --import tsx src/scripts/simulator-preview.ts --download
```

預覽輸出至 `previews/simulator/`，其中 `ten-conversion-rewards.webp` 包含普通重複、最後一個星魂及滿星魂後的四／五星轉化，`single-duplicate-five.webp` 和 `single-duplicate-four.webp` 用於檢查單抽兩個獎勵區塊。移除 `--download` 可用本機及快取圖片驗證；缺圖會報錯，不產生空白角色卡。正式啟用需依現有部署流程編譯並重新啟動機器人，本次預覽及測試不會自行重啟。
