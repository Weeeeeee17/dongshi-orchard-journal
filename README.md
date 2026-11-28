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
- 點頁首齒輪「設定」，可切換華語、臺語或客語（大埔腔），也可將字級調到 100%、115%、130% 或 150%。閱讀設定保存在瀏覽器，日誌由農友輸入的作物名稱、區塊名稱和內容以原文顯示。
- 頁首的「分享網站」提供公開網址、QR Code 和 PNG 下載。掃碼可開啟同一個公開網站。
- 日誌儲存在目前的瀏覽器。換裝置或主機網址前，使用頁尾的「日誌備份」下載 JSON，再於新位置匯入。匯入會合併紀錄。
- 可搭配使用「近 4 個月／近 3 年／近 10 年」和季節或月份篩選。近 4 個月的氣象按週彙整，近 3 年與近 10 年從首年 1 月 1 日起按曆年彙整，包含當年度已有觀測的日期。冬季使用各曆年的 1、2、12 月。
- 均溫採有效日均溫的平均，日夜溫差採有效的每日最高溫減最低溫後再平均。雨量採有效日雨量加總。可在氣象回顧展開表格確認日期和有效天數。

## 氣象來源與更新

`data/dongshi_daily_weather.csv` 取自 [中央氣象署 CODiS](https://codis.cwa.gov.tw/StationData) 東勢站（`C0F850`），收錄 2016-11-01 至 2026-11-27 的逐日資料。測站觀測反映測站位置的天氣。沒有公開觀測的日誌日期會顯示缺資料。積冷時數需要逐時溫度，這份逐日資料可用於均溫、溫差和降雨回顧。

更新至最近已完成日期會重新查詢最後一筆所在的月份，保留較早的資料。可用 `--start YYYY-MM-DD --end YYYY-MM-DD` 指定範圍。

```powershell
python scripts/fetch_dongshi_weather.py
```

## GitHub Pages

GitHub Pages 的發布來源為 `main` 的 `/docs`，會使用同一套日誌介面和東勢逐日氣象資料。修改介面或更新氣象後，請重新產生 `docs/` 並一併推送。

```powershell
python scripts/build_pages.py
```

瀏覽器會依網站網址保存日誌。從本機版切換到線上版，可以使用「日誌備份」移轉既有觀察。

如果公開網址有變動，請先更新 `dashboard/share-url.txt`，再執行 `python -m pip install "qrcode[pil]"`、`python scripts/generate_share_qr.py` 和 `python scripts/build_pages.py`，讓連結和 QR Code 一起更新。

## 背景圖

`dashboard/orchard-morning.webp` 以內建 ImageGen 生成並轉為 WebP，作為台灣山城果園的情境圖。

> Use case: photorealistic-natural. Asset type: responsive dashboard hero photo. Create a wide landscape photograph of a quiet hillside fruit orchard in central Taiwan, inspired by the valleys near Dongshi. Rows of lush fruit trees and a faint footpath, layered blue-green ridges with soft morning mist, warm peach-gold early daylight. Composition: panoramic 3:2 crop, orchard in foreground/midground, calm upper-left sky and hill haze to support a translucent title panel there, stronger tree and valley detail on the right. Natural Taiwanese subtropical landscape, understated editorial travel photography, authentic leaf texture and soft atmosphere. No people, buildings, lettering, logos, interfaces, or watermarks.

原專題開發團隊：王云暘、許哲睿、蔡秉倫、羅廷恩、歐瑋凡、曾鈺竣、徐婕。
