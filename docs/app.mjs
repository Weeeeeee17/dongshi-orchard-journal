const STORAGE_KEY = "dongshi-orchard-journal-v1";
const DAY = 86_400_000;
const CATEGORIES = ["巡園觀察", "開花", "田間作業", "採收", "異常"];
const SEASONS = { spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], winter: [12, 1, 2] };
const LABELS = { mean: "平均氣溫", dtr: "平均日夜溫差", rain: "累積雨量" };
const numberFormat = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 1 });

const escapeHTML = value => String(value).replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));
const iso = time => new Date(time).toISOString().slice(0, 10);
const midnight = date => Date.parse(`${date}T00:00:00Z`);
const shiftDays = (date, days) => iso(midnight(date) + days * DAY);
const numeric = value => Number.isFinite(value);
const format = (value, unit = "") => numeric(value) ? `${numberFormat.format(value)}${unit ? ` ${unit}` : ""}` : "—";
const shortDate = date => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

function shiftMonths(date, by) {
  const [year, month, day] = date.split("-").map(Number);
  const endOfMonth = new Date(Date.UTC(year, month + by, 0)).getUTCDate();
  return iso(Date.UTC(year, month - 1 + by, Math.min(day, endOfMonth)));
}

function rangeFor(period, today) {
  const year = Number(today.slice(0, 4));
  return { start: period === "months" ? shiftMonths(today, -4) : `${year - Number(period) + 1}-01-01`, end: today };
}

function inRange(date, range, season) {
  if (date < range.start || date > range.end) return false;
  const month = Number(date.slice(5, 7));
  return season === "all" || (SEASONS[season] || [Number(season)]).includes(month);
}

function average(values) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

function statistics(rows) {
  const means = rows.map(({ mean }) => mean).filter(numeric);
  const differences = rows.filter(({ high, low }) => numeric(high) && numeric(low) && high >= low)
    .map(({ high, low }) => high - low);
  const rain = rows.map(row => row.rain).filter(numeric);
  return {
    mean: average(means), meanDays: means.length,
    dtr: average(differences), dtrDays: differences.length,
    rain: rain.length ? rain.reduce((total, value) => total + value, 0) : null, rainDays: rain.length,
  };
}

function weatherBuckets(rows, byWeek) {
  const groups = new Map();
  for (const row of rows) {
    const dayOfWeek = new Date(midnight(row.date)).getUTCDay();
    const key = byWeek ? shiftDays(row.date, -((dayOfWeek + 6) % 7)) : row.date.slice(0, 4);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()].map(days => ({
    label: byWeek ? shortDate(days[0].date) : days[0].date.slice(0, 4),
    dates: `${days[0].date} ～ ${days.at(-1).date}`,
    ...statistics(days),
  }));
}

function chartMarkup(points, metric) {
  const bars = metric === "rain";
  const unit = bars ? "mm" : "°C";
  const available = points.map(point => point[metric]).filter(numeric);
  if (!available.length) return '<p class="empty">所選期間沒有可用的氣象觀測。</p>';

  const min = Math.min(...available);
  const max = Math.max(...available);
  const magnitude = bars ? max : max - min;
  const step = (bars ? [1, 5, 10, 25, 50, 100, 250, 500, 1000] : [1, 2, 3, 5, 10])
    .find(candidate => candidate * 3 >= magnitude) || (bars ? 2000 : 20);
  const floor = bars ? 0 : Math.floor(min / step) * step;
  const ceil = Math.max(floor + step * 2, Math.ceil(max / step) * step);
  const x = i => (i + 0.5) * 100 / points.length;
  const y = value => 92 - 84 * (value - floor) / (ceil - floor);

  const ticks = Array.from({ length: Math.round((ceil - floor) / step) + 1 }, (_, i) => floor + i * step);
  const grid = ticks.map(tick => `<line class="plot-grid" x1="0" x2="100" y1="${y(tick)}" y2="${y(tick)}"/>`).join("");
  const axis = ticks.map(tick => `<span style="--y:${y(tick)}%">${format(tick)}</span>`).join("");
  const segments = [[]];
  const marks = points.map((point, i) => {
    const value = point[metric];
    if (!numeric(value)) {
      if (segments.at(-1).length) segments.push([]);
      return "";
    }
    const position = x(i);
    const height = y(value);
    const detail = `${escapeHTML(point.dates)}，${LABELS[metric]} ${format(value, unit)}`;
    if (bars) {
      const width = Math.min(7, 68 / points.length);
      return `<rect class="plot-bar" x="${position - width / 2}" y="${height}" width="${width}" height="${92 - height}" rx="0.65"><title>${detail}</title></rect>`;
    }
    segments.at(-1).push([position, height]);
    return `<ellipse class="plot-dot" cx="${position}" cy="${height}" rx="0.72" ry="1.65" vector-effect="non-scaling-stroke"><title>${detail}</title></ellipse>`;
  }).join("");
  const trend = bars ? "" : segments.filter(segment => segment.length > 1).map(segment => {
    const coordinates = segment.map(([position, height]) => `${position},${height}`).join(" ");
    return `<polygon class="plot-fill" points="${segment[0][0]},92 ${coordinates} ${segment.at(-1)[0]},92"/><polyline class="plot-line" points="${coordinates}"/>`;
  }).join("");
  const display = Math.min(5, points.length);
  const labels = Array.from({ length: display }, (_, i) => {
    const index = display === 1 ? 0 : Math.round(i * (points.length - 1) / (display - 1));
    const position = display === 1 ? 0 : i === 0 ? 0 : i === display - 1 ? 100 : x(index);
    return `<span style="--x:${position}%">${escapeHTML(points[index].label)}</span>`;
  }).join("");
  return `<figure class="chart" aria-label="${LABELS[metric]}走勢，單位 ${unit}">
    <div class="chart-axis" aria-hidden="true">${axis}</div>
    <div class="chart-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${LABELS[metric]}">${grid}${trend}${marks}</svg></div>
    <div class="chart-labels">${labels}</div>
  </figure>`;
}

function exampleEntries(today) {
  return [
    { days: 3, category: "巡園觀察", zone: "山腳 A 區", crop: "柑橘", note: "雨後巡園，坡腳較濕。下次巡查再確認排水口。" },
    { days: 12, category: "採收", zone: "向陽 B 區", crop: "甜柿", note: "開始記錄第一批採收，較晚成熟的區塊留待下次巡園。" },
    { days: 26, category: "田間作業", zone: "山腳 A 區", crop: "梨", note: "清理落枝，記下需要補強的棚架位置。" },
  ].map(({ days, ...entry }, index) => ({ ...entry, id: `example-${index}`, date: shiftDays(today, -days) }));
}

function validEntry(entry, today) {
  return entry && typeof entry.id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(entry.id)
    && typeof entry.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    && numeric(midnight(entry.date)) && iso(midnight(entry.date)) === entry.date && entry.date <= today
    && CATEGORIES.includes(entry.category)
    && [[entry.zone, 40], [entry.crop, 40], [entry.note, 1200]].every(([value, limit]) => (
      typeof value === "string" && value.trim().length > 0 && value.length <= limit
    ))
    && (!entry.photo || (typeof entry.photo === "string" && entry.photo.length <= 380_000
      && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(entry.photo)));
}

function readJournal(today) {
  const entries = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  if (!Array.isArray(entries) || !entries.every(entry => validEntry(entry, today))) {
    throw new Error("無法讀取本機日誌");
  }
  return entries;
}

function saveJournal(entries) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

async function photoData(file) {
  if (!file?.size) return "";
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error("請挑選小於 15 MB 的 JPEG、PNG 或 WebP 照片。");
  }
  let image;
  try {
    image = await createImageBitmap(file);
    const ratio = Math.min(1, 850 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const context = canvas.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.74);
  } catch {
    throw new Error("這張照片無法讀取，請重新挑選。");
  } finally {
    image?.close();
  }
}

export default function mount({ parentElement, data }) {
  const root = parentElement.querySelector("#orchard-journal");
  if (!root || !Array.isArray(data)) return undefined;
  const get = selector => root.querySelector(selector);
  const all = selector => [...root.querySelectorAll(selector)];
  const [today, observations, hero] = data;
  const weather = observations.map(([date, mean, high, low, rain]) => ({ date, mean, high, low, rain }));
  const weatherByDate = new Map(weather.map(row => [row.date, row]));
  const controller = new AbortController();
  const on = (target, type, handler) => target.addEventListener(type, handler, { signal: controller.signal });
  const season = get("#season");
  const zone = get("#zone-filter");
  const crop = get("#crop-filter");
  const tempMetric = get("#temperature-metric");
  const dialog = get("#entry-dialog");
  const form = get("#entry-form");
  const message = get("#form-message");
  const field = name => form.elements.namedItem(name);
  let entries = [];
  let page = "journal";
  let limit = 12;
  let editingId = null;
  let examples = false;
  let noticeTimer;

  if (hero?.startsWith("data:image/webp;base64,")) root.style.setProperty("--hero-image", `url(${hero})`);
  get("#month-options").innerHTML = Array.from({ length: 12 }, (_, index) => (
    `<option value="${index + 1}">每年 ${index + 1} 月</option>`
  )).join("");
  field("date").max = today;
  field("date").min = "1900-01-01";

  function notify(text) {
    const notice = get("#orchard-notice");
    clearTimeout(noticeTimer);
    notice.textContent = text;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 5000);
  }

  try { entries = readJournal(today); }
  catch { notify("目前無法讀取瀏覽器的日誌儲存空間。"); }
  examples = entries.length === 0;

  function optionsFor(key) {
    const active = examples && !entries.length ? exampleEntries(today) : entries;
    return [...new Set(active.map(entry => entry[key]))].sort((a, b) => a.localeCompare(b, "zh-TW"));
  }

  function refreshFilter(select, key, initial) {
    const current = select.value;
    select.replaceChildren(new Option(initial, ""), ...optionsFor(key).map(value => new Option(value, value)));
    if ([...select.options].some(option => option.value === current)) select.value = current;
  }

  function showSnapshot() {
    const latest = weather.findLast(row => row.date <= today && numeric(row.mean));
    get("#weather-snapshot").innerHTML = latest ? `
      <div class="snapshot-meta"><span>東勢站｜最近日觀測</span><time datetime="${latest.date}">${escapeHTML(latest.date)}</time></div>
      <div class="snapshot-value">${format(latest.mean)} <span>°C 日均溫</span></div>
      <p class="snapshot-context">最低 ${format(latest.low, "°C")} · 最高 ${format(latest.high, "°C")}<br>降雨 ${format(latest.rain, "mm")}</p>`
      : '<div class="snapshot-meta">東勢站｜日觀測</div><p class="snapshot-context">目前沒有可用觀測。</p>';
  }

  function paintEntries(range, simply) {
    const isExample = examples && !entries.length;
    const active = isExample ? exampleEntries(today) : entries;
    const filtered = active.filter(entry => inRange(entry.date, range, season.value)
      && (!zone.value || entry.zone === zone.value) && (!crop.value || entry.crop === crop.value))
      .sort((a, b) => b.date.localeCompare(a.date));
    const toggle = get("#toggle-examples");
    toggle.hidden = entries.length > 0;
    toggle.textContent = isExample ? "關閉示範" : "查看示範";
    get("#journal-summary").textContent = `${simply} · ${isExample ? "示範日誌" : "我的日誌"} ${filtered.length} 筆`;
    const list = get("#journal-entries");
    if (!filtered.length) {
      list.innerHTML = `<div class="empty"><p>${entries.length || isExample ? "所選日期與條件中沒有紀錄。" : "巡園時，先記下你的第一筆觀察。"}</p>
        <button class="button primary" type="button" data-add>新增觀察</button></div>`;
      return;
    }

    list.innerHTML = `<ol class="entry-list">${filtered.slice(0, limit).map(entry => {
      const observation = weatherByDate.get(entry.date);
      const dayWeather = observation
        ? `東勢站　最低 ${format(observation.low, "°C")} · 最高 ${format(observation.high, "°C")} · 降雨 ${format(observation.rain, "mm")}`
        : "當日氣象尚無可用觀測";
      return `<li class="entry"><div class="entry-head"><time datetime="${entry.date}">${entry.date}</time>
        <span class="entry-category">${escapeHTML(entry.category)}</span><strong>${escapeHTML(entry.zone)} · ${escapeHTML(entry.crop)}</strong>
        ${isExample ? "" : `<button class="entry-edit" type="button" data-edit="${escapeHTML(entry.id)}">編輯</button>`}</div>
        <p class="entry-text">${escapeHTML(entry.note)}</p><p class="entry-weather">${dayWeather}</p>
        ${entry.photo ? `<img class="entry-photo" src="${escapeHTML(entry.photo)}" loading="lazy" alt="果園觀察照片">` : ""}</li>`;
    }).join("")}</ol>${filtered.length > limit ? '<button class="button subtle" id="more-entries" type="button">顯示更多紀錄</button>' : ""}`;
  }

  function paintWeather(rows, buckets, context, byWeek) {
    const unit = byWeek ? "每週" : "每年";
    get("#context-period").textContent = `${context} · ${unit}平均（°C）`;
    get("#context-chart").innerHTML = chartMarkup(buckets, "mean");
    if (page !== "weather") return;

    const stats = statistics(rows);
    const latest = rows.at(-1)?.date;
    get("#weather-period").textContent = `${context} · ${latest ? `觀測至 ${latest}` : "無可用觀測"}`;
    get("#temperature-unit").textContent = `${unit}${LABELS[tempMetric.value]}（°C）`;
    get("#rain-unit").textContent = `${unit}實測加總（mm）`;
    get("#weather-metrics").innerHTML = ["mean", "dtr", "rain"].map(key => {
      const unit = key === "rain" ? "mm" : "°C";
      return `<div class="glass metric"><p>${LABELS[key]}</p><strong>${format(stats[key])} <span>${unit}</span></strong><p class="muted">${stats[`${key}Days`]} 日有效觀測</p></div>`;
    }).join("");
    get("#temperature-chart").innerHTML = chartMarkup(buckets, tempMetric.value);
    get("#rain-chart").innerHTML = chartMarkup(buckets, "rain");
    get("#weather-table").innerHTML = buckets.length ? `<div class="table-wrap"><table>
      <thead><tr><th>觀測日期</th><th>均溫</th><th>日夜溫差</th><th>雨量</th></tr></thead><tbody>
      ${buckets.map(bucket => `<tr><td>${escapeHTML(bucket.dates)}</td><td>${format(bucket.mean, "°C")}（${bucket.meanDays} 日）</td>
        <td>${format(bucket.dtr, "°C")}（${bucket.dtrDays} 日）</td><td>${format(bucket.rain, "mm")}（${bucket.rainDays} 日）</td></tr>`).join("")}
      </tbody></table></div><p class="muted">括號內為有效觀測日數。部分期間及缺測日會影響累積雨量比較。</p>`
      : '<p class="muted">所選期間無可用觀測。</p>';
  }

  function render() {
    const period = get('input[name="period"]:checked').value;
    const byWeek = period === "months";
    const range = rangeFor(period, today);
    const context = `${byWeek ? "近 4 個月" : `${range.start.slice(0, 4)}–${range.end.slice(0, 4)} 年`}${season.value === "all" ? "" : ` · ${season.selectedOptions[0].textContent}`}`;
    get("#journal-page").hidden = page !== "journal";
    get("#weather-page").hidden = page !== "weather";
    all(".diary-filter").forEach(label => { label.hidden = page !== "journal"; });
    all(".pages button").forEach(button => button.setAttribute("aria-pressed", String(page === button.dataset.page)));
    refreshFilter(zone, "zone", "所有區塊");
    refreshFilter(crop, "crop", "所有作物");
    paintEntries(range, context);
    const rows = weather.filter(row => inRange(row.date, range, season.value));
    paintWeather(rows, weatherBuckets(rows, byWeek), context, byWeek);
  }

  function openEntry(id = null) {
    if (dialog.open) return;
    const entry = entries.find(entry => entry.id === id);
    editingId = entry?.id || null;
    message.textContent = "";
    form.reset();
    field("date").value = entry?.date || today;
    for (const key of ["category", "zone", "crop", "note"]) {
      if (entry) field(key).value = entry[key];
    }
    for (const [fieldName, listId] of [["zone", "#known-zones"], ["crop", "#known-crops"]]) {
      const values = [...new Set(entries.map(entry => entry[fieldName]))];
      get(listId).replaceChildren(...values.map(value => new Option(value, value)));
    }
    get("#entry-title").textContent = entry ? "編輯觀察" : "新增觀察";
    dialog.showModal();
  }

  on(root, "click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.page) {
      page = button.dataset.page;
      render();
    }
    if (button.matches(".add-entry, [data-add]")) openEntry();
    if (button.dataset.edit) openEntry(button.dataset.edit);
    if (button.id === "cancel-entry" && !get('#entry-form button[type="submit"]').disabled) dialog.close();
    if (button.id === "toggle-examples") { examples = !examples; render(); }
    if (button.id === "more-entries") { limit += 12; render(); }
  });

  on(root, "change", event => {
    if (event.target.matches('input[name="period"], #season, #zone-filter, #crop-filter, #temperature-metric')) {
      limit = 12;
      render();
    }
  });

  const submit = get('#entry-form button[type="submit"]');
  on(dialog, "cancel", event => { if (submit.disabled) event.preventDefault(); });
  on(form, "submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    message.textContent = "";
    submit.disabled = true;
    const fields = new FormData(form);
    const id = editingId || crypto.randomUUID();
    const entry = { id };
    for (const name of ["date", "category", "zone", "crop", "note"]) entry[name] = String(fields.get(name)).trim();
    try {
      entry.photo = await photoData(fields.get("photo"));
      const latest = readJournal(today);
      const previous = latest.find(item => item.id === id);
      if (!entry.photo) entry.photo = previous?.photo || "";
      if (!validEntry(entry, today)) throw new Error("請確認日期，以及區塊、作物和觀察內容都已填寫。");
      const next = [entry, ...latest.filter(item => item.id !== id)];
      saveJournal(next);
      entries = next;
      examples = false;
      page = "journal";
      zone.value = "";
      crop.value = "";
      season.value = "all";
      const visiblePeriod = entry.date >= rangeFor("months", today).start ? "months" : "10";
      get(`input[name="period"][value="${visiblePeriod}"]`).checked = true;
      render();
      dialog.close();
      notify("觀察已儲存到此瀏覽器。");
    } catch (error) {
      message.textContent = error.name === "QuotaExceededError" ? "瀏覽器空間不足，請先下載備份或改用較小的照片。"
        : error instanceof DOMException ? "目前無法使用瀏覽器儲存空間。" : error.message;
    } finally {
      submit.disabled = false;
    }
  });

  on(get("#export-journal"), "click", () => {
    const blob = new Blob([JSON.stringify({ version: 1, entries }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dongshi-journal-${today}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  on(get("#import-journal"), "change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error("備份檔案超過 8 MB。");
      const backup = JSON.parse(await file.text());
      if (backup?.version !== 1 || !Array.isArray(backup.entries)
        || !backup.entries.every(entry => validEntry(entry, today))) throw new Error("備份格式不符。");
      const merged = new Map(readJournal(today).map(entry => [entry.id, entry]));
      const before = merged.size;
      for (const entry of backup.entries) if (!merged.has(entry.id)) merged.set(entry.id, entry);
      const next = [...merged.values()];
      saveJournal(next);
      entries = next;
      examples = false;
      render();
      notify(`已匯入 ${entries.length - before} 筆觀察。`);
    } catch {
      notify("備份匯入失敗，請檢查檔案內容與瀏覽器儲存空間。");
    } finally {
      event.target.value = "";
    }
  });

  on(window, "storage", event => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try { entries = readJournal(today); render(); }
    catch { notify("無法讀取其他分頁寫入的日誌。"); }
  });
  showSnapshot();
  render();
  return () => {
    controller.abort();
    clearTimeout(noticeTimer);
    if (dialog.open) dialog.close();
  };
}
