# Auto Mimo

使用 `/automimo` 開啟私人設定面板，選擇 HoYoLAB 帳號與領獎 UID、獎勵及兌換順位、私訊／頻道／關閉通知，最後啟用。每項設定按「儲存」立即生效；完成僅關閉面板。`/automimo enable:off` 會停用本人全部 Mimo 帳號。

預設只兌換星瓊；高順位獎勵積分不足或缺貨時保留積分，只有個人額度已用完才往下一順位。免費頭像框等未支援的裝飾商品會略過。未完成的遊戲任務不會偽造完成；只嘗試支援的點擊／瀏覽類任務並領取官方確認完成的積分。

設定與結果圖沿用 ZZZ 的呈現方式，使用 HSR 星瓊、信用點、經驗材料的既有官方素材，支援繁中、簡中、英文。結果包含積分取得／消耗／餘額、UID、獎勵數量與實際兌換狀態；私人兌換碼不出現在公開通知，僅在本人歷史面板顯示尚待兌換的碼。圖片產生失敗會提供文字附件。

## 執行與恢復

主叢集每分鐘檢查佇列；每帳號正常完成後一小時再次到期，依到期順序每批最多處理 25 個帳號，實際時間受限流與排隊影響。API 請求至少間隔一秒。待兌換碼依退避時間續試，不需等待下一小時；未處理完前不再購買。

購買前將意圖寫入 SQLite，取得碼後先保存再兌換。購買結果不明時比對官方積分紀錄；無法唯一核對就暫停新購買，避免重複消耗積分。私人碼與公開自動兌換共用 UID 冷卻。通知重試不重做交易，永久無效的目的地會關閉通知。

登入失效會嘗試現有憑證更新，無法恢復時停用該帳號；重新綁定後在面板啟用。積分領取也保存結果，可從 `mimo_configs`、`mimo_purchases`、`mimo_results` 檢查實際執行狀況。

## 舊設定遷移

首次啟動逐位匯入原有 `autoMimo` 訂閱，保留通知頻道與標註設定。每個 HoYoLAB 帳號只由一位 Discord 使用者排程；有唯一有效角色者延續啟用、預設兌換星瓊，多個有效角色者需先選擇領獎 UID，失效登入需重新綁定。遷移標記持久化，不會在重啟後覆蓋新版設定或重新啟用已停用帳號。

## 驗證

`npx jest --runInBand tests/autoMimo.test.ts tests/mimoMigration.test.ts tests/mimoNotifications.test.ts tests/mimoPanel.test.ts tests/mimoPanelRendering.test.ts tests/mimoCard.test.ts tests/mimoCooldown.test.ts tests/redeemEngine.test.ts`

`npx tsx src/scripts/previewMimo.ts` 產生合成資料示意圖。

`node dist/scripts/validateMimoReadOnly.js /path/to/json.sqlite` 只讀檢查遷移候選與官方 API 欄位，不領積分、不購買、不兌換、不發送訊息。
