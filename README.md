# 山城果記｜東勢果園觀察日誌

記下不同作物和園區的巡園觀察、開花、農務與採收，回看當時的氣溫和降雨。介面採用毛玻璃材質，桌面和手機都可以使用。

## 本機啟動

```powershell
python -m pip install -r requirements.txt
python -m streamlit run app.py
```

在瀏覽器開啟 Streamlit 印出的本機網址。第一次進入會顯示有標示的示範日誌，新增個人紀錄後會切換為自己的時間軸。

## 日誌與回顧

- 一筆紀錄包含日期、果園區塊、作物、類型和內容。可附上一張照片，也可以再編輯。
- 新增觀察時會帶入上次儲存的果園區塊和作物，可直接修改，或按「清空兩欄」重新填寫。
- 點頁首齒輪「設定」可切換首頁版面。天氣優先先顯示目前天氣與前 3 天預報，可展開至 7 天。日誌優先先顯示最近一筆和觀察時間軸。預設的巡園首頁把目前天氣和新增觀察排在首頁前段。
- 同一個面板也可切換華語、臺語或客語（大埔腔），並將字級調到 100%、115%、130% 或 150%。版面、語言和字級保存在瀏覽器，作物名稱、區塊名稱和日誌內容以輸入的原文顯示。
- 頁首的「分享網站」提供公開網址、QR Code 和 PNG 下載。掃碼可開啟同一個公開網站。
- 日誌儲存在目前的瀏覽器。換裝置或主機網址前，使用頁尾的「日誌備份」下載 JSON，再於新位置匯入。匯入會合併紀錄。
- 可搭配使用「近 4 個月／近 3 年／近 10 年」和季節或月份篩選。近 4 個月的氣象按週彙整，近 3 年與近 10 年從首年 1 月 1 日起按曆年彙整，包含當年度已有觀測的日期。冬季使用各曆年的 1、2、12 月。
- 均溫採有效日均溫的平均，日夜溫差採有效的每日最高溫減最低溫後再平均。雨量採有效日雨量加總。可在氣象回顧展開表格確認日期和有效天數。

## 氣象來源與更新

`data/dongshi_daily_weather.csv` 取自 [中央氣象署 CODiS](https://codis.cwa.gov.tw/StationData) 東勢站（`C0F850`），收錄自 2016-11-01 起的逐日資料。公開網站會顯示最近一筆實測日期，沒有公開觀測的日誌日期會顯示缺資料。積冷時數需要逐時溫度，這份逐日資料可用於均溫、溫差和降雨回顧。

首頁的目前天氣和明日起 7 天預報取自 [Open-Meteo](https://open-meteo.com/en/docs) 非商用免費 API，使用東勢站周邊固定座標和臺灣時間。目前天氣為模式估算，頁面會顯示估算時間。開啟頁面時載入，在前景時每 15 分鐘重新查詢。預報卡的降雨機率是當日各時段的最高值。

網頁在前景閒置 60 秒後會播放七天預報跑馬燈。可從預報卡按「預覽跑馬燈」，播放時可暫停或返回頁面。右上角齒輪可關閉自動播放。裝置設定減少動態效果時，使用靜態預報卡。

更新至最近已完成日期會重新查詢最後一筆所在的月份，保留較早的資料。可用 `--start YYYY-MM-DD --end YYYY-MM-DD` 指定範圍。

```powershell
python scripts/fetch_dongshi_weather.py
```

## GitHub Pages

公開網站由 GitHub Actions 建置並部署至 GitHub Pages。推送 `main` 或每日臺灣時間 10:37 的排程會重新取得東勢站觀測、建置並發布 `docs/`。更新失敗時保留前一次成功發布的版本，可在 Actions 頁面手動重跑。公開儲存庫使用免費標準 runner。

可在本機重新產生 `docs/` 預覽。

```powershell
python scripts/build_pages.py
```

瀏覽器會依網站網址保存日誌。從本機版切換到線上版，可以使用「日誌備份」移轉既有觀察。

如果公開網址有變動，請先更新 `dashboard/share-url.txt`，再執行 `python -m pip install "qrcode[pil]"`、`python scripts/generate_share_qr.py` 和 `python scripts/build_pages.py`，讓連結和 QR Code 一起更新。

## 背景圖

`dashboard/orchard-morning.webp` 以內建 ImageGen 生成並轉為 WebP，作為台灣山城果園的情境圖。

> Use case: photorealistic-natural. Asset type: responsive dashboard hero photo. Create a wide landscape photograph of a quiet hillside fruit orchard in central Taiwan, inspired by the valleys near Dongshi. Rows of lush fruit trees and a faint footpath, layered blue-green ridges with soft morning mist, warm peach-gold early daylight. Composition: panoramic 3:2 crop, orchard in foreground/midground, calm upper-left sky and hill haze to support a translucent title panel there, stronger tree and valley detail on the right. Natural Taiwanese subtropical landscape, understated editorial travel photography, authentic leaf texture and soft atmosphere. No people, buildings, lettering, logos, interfaces, or watermarks.

原專題開發團隊：王云暘、許哲睿、蔡秉倫、羅廷恩、歐瑋凡、曾鈺竣、徐婕。
