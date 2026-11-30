const STORAGE_KEY = "dongshi-orchard-journal-v1";
const PREFERENCES_KEY = "dongshi-orchard-preferences-v1";
const DAY = 86_400_000;
const CATEGORIES = {
  "巡園觀察": "category_patrol", "開花": "category_bloom", "田間作業": "category_work",
  "採收": "category_harvest", "異常": "category_issue",
};
const SEASONS = { spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], winter: [12, 1, 2] };
const LOCALES = {
  zh: { column: 0, tag: "zh-Hant-TW" },
  nan: { column: 1, tag: "nan-Hant-TW" },
  hak: { column: 2, tag: "hak-Hant-TW" },
};
const TEXT_SIZES = [100, 115, 130, 150];
const HOME_LAYOUTS = ["patrol", "weather-first", "journal-first"];
const TAIPEI_OFFSET = 8 * 60 * 60 * 1000;
const FORECAST_REFRESH = 15 * 60 * 1000;
const STANDBY_DELAY = 60 * 1000;
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
  latitude: "24.246428", longitude: "120.833047", timezone: "Asia/Taipei",
  current: "temperature_2m,weather_code,is_day",
  daily: "temperature_2m_min,temperature_2m_max,precipitation_probability_max,weather_code",
  forecast_days: "8",
});
const numberFormat = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 1 });
const weekday = new Intl.DateTimeFormat("zh-TW", { weekday: "short", timeZone: "UTC" });

const escapeHTML = value => String(value).replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));
const iso = time => new Date(time).toISOString().slice(0, 10);
const midnight = date => Date.parse(`${date}T00:00:00Z`);
const shiftDays = (date, days) => iso(midnight(date) + days * DAY);
const numeric = value => Number.isFinite(value);
const format = (value, unit = "") => numeric(value) ? `${numberFormat.format(value)}${unit ? ` ${unit}` : ""}` : "—";
const shortDate = date => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

function sky(code, isDay = true) {
  if (code === 0) return [isDay ? "☀️" : "🌙", "sky_clear"];
  if (code === 1) return [isDay ? "🌤️" : "🌙", "sky_partial"];
  if (code === 2) return ["⛅", "sky_cloud"];
  if (code === 3) return ["☁️", "sky_overcast"];
  if ([45, 48].includes(code)) return ["🌫️", "sky_fog"];
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return ["🌧️", "sky_rain"];
  if ([71, 73, 75, 77, 85, 86].includes(code)) return ["❄️", "sky_snow"];
  if ([95, 96, 97, 99].includes(code)) return ["⛈️", "sky_storm"];
  return ["", "sky_unknown"];
}

function forecastData({ current, daily }, now) {
  const day = iso(now + TAIPEI_OFFSET);
  const times = Array.isArray(daily?.time) ? daily.time : [];
  const dates = Array.from({ length: 7 }, (_, index) => shiftDays(day, index + 1));
  const days = dates.every(date => times.includes(date)) ? dates.map(date => {
    const index = times.indexOf(date);
    const chance = daily.precipitation_probability_max?.[index];
    return {
      date,
      low: daily.temperature_2m_min?.[index],
      high: daily.temperature_2m_max?.[index],
      code: daily.weather_code?.[index],
      chance: numeric(chance) && chance >= 0 && chance <= 100 ? chance : null,
    };
  }) : [];
  const time = current?.time;
  const age = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time) ? now - Date.parse(`${time}+08:00`) : NaN;
  const live = numeric(current?.temperature_2m) && age >= -FORECAST_REFRESH && age < 6 * FORECAST_REFRESH
    ? { time, temperature: current.temperature_2m, code: current.weather_code, isDay: current.is_day !== 0 }
    : null;
  return { live, days };
}

function readPreferences() {
  try {
    const stored = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || "{}");
    return {
      language: Object.hasOwn(LOCALES, stored?.language) ? stored.language : "zh",
      textSize: TEXT_SIZES.includes(stored?.textSize) ? stored.textSize : 100,
      layout: HOME_LAYOUTS.includes(stored?.layout) ? stored.layout : "patrol",
      autoStandby: stored?.autoStandby !== false,
    };
  } catch {
    return { language: "zh", textSize: 100, layout: "patrol", autoStandby: true };
  }
}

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

function chartMarkup(points, metric, t) {
  const bars = metric === "rain";
  const unit = bars ? "mm" : "°C";
  const available = points.map(point => point[metric]).filter(numeric);
  if (!available.length) return `<p class="empty">${escapeHTML(t("no_weather_period"))}</p>`;
  const label = t(metric);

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
    const detail = escapeHTML(`${point.dates}，${label} ${format(value, unit)}`);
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
  return `<figure class="chart" aria-label="${escapeHTML(t("chart_description", { metric: label, unit }))}">
    <div class="chart-axis" aria-hidden="true">${axis}</div>
    <div class="chart-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${escapeHTML(label)}">${grid}${trend}${marks}</svg></div>
    <div class="chart-labels">${labels}</div>
  </figure>`;
}

function exampleEntries(today) {
  return [
    { days: 3, category: "巡園觀察", zone: "demo_zone_a", crop: "demo_citrus", note: "demo_note_rain" },
    { days: 12, category: "採收", zone: "demo_zone_b", crop: "demo_persimmon", note: "demo_note_harvest" },
    { days: 26, category: "田間作業", zone: "demo_zone_a", crop: "demo_pear", note: "demo_note_work" },
  ].map(({ days, ...entry }, index) => ({ ...entry, id: `example-${index}`, date: shiftDays(today, -days) }));
}

function validEntry(entry, today) {
  return entry && typeof entry.id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(entry.id)
    && typeof entry.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    && numeric(midnight(entry.date)) && iso(midnight(entry.date)) === entry.date && entry.date <= today
    && typeof entry.category === "string" && Object.hasOwn(CATEGORIES, entry.category)
    && [[entry.zone, 40], [entry.crop, 40], [entry.note, 1200]].every(([value, limit]) => (
      typeof value === "string" && value.trim().length > 0 && value.length <= limit
    ))
    && (!entry.photo || (typeof entry.photo === "string" && entry.photo.length <= 380_000
      && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(entry.photo)));
}

function readJournal(today) {
  const entries = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  if (!Array.isArray(entries) || !entries.every(entry => validEntry(entry, today))) {
    throw new Error("journal_unavailable");
  }
  return entries;
}

function saveJournal(entries) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

async function photoData(file) {
  if (!file?.size) return "";
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error("photo_type_error");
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
    throw new Error("photo_read_error");
  } finally {
    image?.close();
  }
}

export default function mount({ parentElement, data }) {
  const root = parentElement.querySelector("#orchard-journal");
  if (!root || !Array.isArray(data)) return undefined;
  const get = selector => root.querySelector(selector);
  const all = selector => [...root.querySelectorAll(selector)];
  const [today, observations, hero, messages, share] = data;
  const preferences = readPreferences();
  const t = (key, values = {}) => {
    const variants = messages[key];
    const message = variants?.[LOCALES[preferences.language].column] ?? variants?.[0] ?? key;
    return message.replace(/\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder);
  };
  const e = (key, values) => escapeHTML(t(key, values));
  const weather = observations.map(([date, mean, high, low, rain]) => ({ date, mean, high, low, rain }));
  const weatherByDate = new Map(weather.map(row => [row.date, row]));
  const latestObservation = weather.findLast(row => row.date <= today);
  const controller = new AbortController();
  const on = (target, type, handler, options = {}) => target.addEventListener(type, handler, { ...options, signal: controller.signal });
  const language = get("#language-select");
  const textSize = get("#text-size-select");
  const layoutSettings = get(".layout-settings");
  const main = get("main");
  const overview = get("#home-overview");
  const forecastPanel = get("#forecast-panel");
  const forecastToggle = get("#forecast-toggle");
  const standbyPreview = get("#open-standby");
  const autoStandby = get("#auto-standby");
  const standbyDialog = get("#standby-dialog");
  const standbyPause = get("#pause-standby");
  const latestEntry = get("#latest-entry");
  const filters = get("#filters");
  const journalPage = get("#journal-page");
  const weatherPage = get("#weather-page");
  const season = get("#season");
  const zone = get("#zone-filter");
  const crop = get("#crop-filter");
  const tempMetric = get("#temperature-metric");
  const dialog = get("#entry-dialog");
  const settingsDialog = get("#settings-dialog");
  const shareDialog = get("#share-dialog");
  const otherDialogs = [dialog, settingsDialog, shareDialog];
  const form = get("#entry-form");
  const message = get("#form-message");
  const field = name => form.elements.namedItem(name);
  let entries = [];
  let page = "journal";
  let limit = 12;
  let editingId = null;
  let examples = false;
  let noticeTimer;
  let requestedAt = 0;
  let forecast = null;
  let forecastExpanded = false;
  let standbyTimer;
  let lastActivity = performance.now();

  if (hero?.startsWith("data:image/webp;base64,")) root.style.setProperty("--hero-image", `url(${hero})`);
  field("date").max = today;
  field("date").min = "1900-01-01";
  language.value = preferences.language;
  textSize.value = preferences.textSize;
  autoStandby.checked = preferences.autoStandby;
  layoutSettings.querySelector(`[value="${preferences.layout}"]`).checked = true;

  function applyLanguage() {
    root.lang = LOCALES[preferences.language].tag;
    if (parentElement === document) {
      document.documentElement.lang = root.lang;
      document.title = `${get("#orchard-title").textContent}｜${t("subtitle")}`;
    }
    for (const element of all("[data-i18n]")) element.textContent = t(element.dataset.i18n);
    for (const [marker, attribute] of [["aria", "aria-label"], ["label", "label"], ["placeholder", "placeholder"], ["alt", "alt"]]) {
      for (const element of all(`[data-i18n-${marker}]`)) {
        element.setAttribute(attribute, t(element.getAttribute(`data-i18n-${marker}`)));
      }
    }
    const selected = season.value;
    get("#month-options").replaceChildren(...Array.from({ length: 12 }, (_, index) => (
      new Option(t("month_option", { month: index + 1 }), index + 1)
    )));
    if (selected) season.value = selected;
  }

  function applyTextSize() {
    root.style.setProperty("--text-scale", preferences.textSize / 100);
    root.dataset.textSize = preferences.textSize;
  }

  function applyLayout() {
    const layout = page === "weather" ? "history" : preferences.layout;
    if (root.dataset.layout === layout) return;
    root.dataset.layout = layout;
    get("#quick-entry").hidden = layout !== "patrol";
    get("#latest-add").hidden = layout !== "journal-first";
    latestEntry.hidden = layout === "history";
    if (layout === "history") {
      main.append(filters, weatherPage, overview, forecastPanel, latestEntry, journalPage);
    } else if (layout === "journal-first") {
      main.append(latestEntry, filters, journalPage, overview, forecastPanel, weatherPage);
    } else {
      main.append(overview, forecastPanel, latestEntry, filters, journalPage, weatherPage);
    }
    showForecast();
  }

  function savePreferences() {
    try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences)); }
    catch { notify(t("preferences_unavailable")); }
  }

  function notify(text) {
    const notice = get("#orchard-notice");
    clearTimeout(noticeTimer);
    notice.textContent = text;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 5000);
  }

  try { entries = readJournal(today); }
  catch { notify(t("journal_unavailable")); }
  examples = entries.length === 0;

  function optionsFor(key) {
    const active = examples && !entries.length ? exampleEntries(today) : entries;
    return [...new Set(active.map(entry => entry[key]))].sort((a, b) => a.localeCompare(b, "zh-TW"));
  }

  function refreshFilter(select, key, initial) {
    const current = select.value;
    const demo = examples && !entries.length;
    select.replaceChildren(new Option(initial, ""), ...optionsFor(key).map(value => new Option(demo ? t(value) : value, value)));
    if ([...select.options].some(option => option.value === current)) select.value = current;
  }

  function showSnapshot() {
    const live = forecast?.live;
    if (live) {
      const [icon, condition] = sky(live.code, live.isDay);
      const time = `${shortDate(live.time)} ${live.time.slice(11)}`;
      get("#weather-snapshot").innerHTML = `
        <div class="snapshot-meta"><span>${e("forecast_current")}</span><time datetime="${live.time}+08:00">${time}</time></div>
        <div class="snapshot-value">${format(live.temperature)} <span>°C</span></div>
        <p class="snapshot-context"><span aria-hidden="true">${icon}</span> ${e(condition)}</p>
        ${latestObservation ? `<p class="snapshot-context">${e("station_through")} <time datetime="${latestObservation.date}">${escapeHTML(latestObservation.date)}</time></p>` : ""}`;
      return;
    }
    const latest = weather.findLast(row => row.date <= today && numeric(row.mean));
    get("#weather-snapshot").innerHTML = latest ? `
      <div class="snapshot-meta"><span>${e("station_latest")}</span><time datetime="${latest.date}">${escapeHTML(latest.date)}</time></div>
      <div class="snapshot-value">${format(latest.mean)} <span>°C ${e("daily_mean")}</span></div>
      <p class="snapshot-context">${e("low")} ${format(latest.low, "°C")} · ${e("high")} ${format(latest.high, "°C")}<br>${e("rainfall")} ${format(latest.rain, "mm")}</p>`
      : `<div class="snapshot-meta">${e("station_daily")}</div><p class="snapshot-context">${e("no_weather")}</p>`;
  }

  function forecastCard(day, hidden = false) {
    const [icon, condition] = sky(day.code);
    const rain = numeric(day.chance) ? ` style="--rain-chance:${day.chance}%"` : "";
    return `<li class="forecast-day"${hidden ? " hidden" : ""}>
      <time class="forecast-date" datetime="${day.date}">${shortDate(day.date)} ${weekday.format(midnight(day.date))}</time>
      <p class="forecast-sky"><span aria-hidden="true">${icon}</span>${e(condition)}</p>
      <p class="forecast-temperature"><span class="sr-only">${e("low")} </span>${format(day.low)}<span aria-hidden="true">–</span><span class="sr-only">，${e("high")} </span>${format(day.high)} °C</p>
      <p class="forecast-rain"${rain}>${e("forecast_rain_chance")} <strong>${format(day.chance, "%")}</strong></p>
    </li>`;
  }

  function showForecast() {
    const panel = get("#weather-forecast");
    const hasForecast = Boolean(forecast?.days.length);
    const hasPreview = root.dataset.layout === "weather-first" && hasForecast;
    const collapsed = hasPreview && !forecastExpanded;
    const live = forecast?.live;
    const theme = live?.isDay === false ? "night" : sky(live?.code)[1];
    forecastPanel.dataset.sky = theme;
    standbyDialog.dataset.sky = theme;
    standbyPreview.hidden = !hasForecast;
    forecastToggle.hidden = !hasPreview;
    forecastToggle.setAttribute("aria-expanded", String(!collapsed));
    forecastToggle.textContent = t(collapsed ? "forecast_expand" : "forecast_collapse");
    if (!hasForecast) {
      panel.innerHTML = `<p class="muted">${e(forecast ? "forecast_unavailable" : "forecast_loading")}</p>`;
      return;
    }
    const cards = forecast.days.map((day, index) => forecastCard(day, collapsed && index >= 3)).join("");
    panel.innerHTML = `<p class="muted">${e("forecast_place")}</p>
      <ol id="forecast-days" class="forecast-days" role="list">${cards}</ol>`;
  }

  const canOpenStandby = () => Boolean(forecast?.days.length) && !document.hidden && !controller.signal.aborted
    && !standbyDialog.open && !otherDialogs.some(modal => modal.open);

  function paintStandby() {
    const cards = forecast.days.map(day => forecastCard(day)).join("");
    get("#standby-track").innerHTML = `<ol class="standby-days" role="list">${cards}</ol>
      <ol class="standby-days" aria-hidden="true">${cards}</ol>`;
  }

  function setStandbyPaused(paused) {
    standbyDialog.dataset.paused = String(paused);
    standbyPause.textContent = t(paused ? "standby_resume" : "standby_pause");
  }

  function openStandby() {
    if (!canOpenStandby()) return;
    clearTimeout(standbyTimer);
    paintStandby();
    setStandbyPaused(false);
    standbyDialog.showModal();
  }

  function scheduleStandby() {
    clearTimeout(standbyTimer);
    if (!preferences.autoStandby || !canOpenStandby()) return;
    const delay = Math.max(0, STANDBY_DELAY - (performance.now() - lastActivity));
    standbyTimer = setTimeout(() => {
      if (performance.now() - lastActivity < STANDBY_DELAY) scheduleStandby();
      else openStandby();
    }, delay);
  }

  function markActivity() {
    lastActivity = performance.now();
  }

  function restartStandby() {
    markActivity();
    scheduleStandby();
  }

  async function refreshForecast() {
    const now = Date.now();
    if (document.hidden || now - requestedAt < FORECAST_REFRESH || controller.signal.aborted) return;
    requestedAt = now;
    try {
      const response = await fetch(FORECAST_URL, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]), cache: "no-store",
      });
      if (!response.ok) throw new Error(`Weather API returned ${response.status}`);
      forecast = forecastData(await response.json(), Date.now());
    } catch {
      forecast = { live: null, days: [] };
    }
    if (!controller.signal.aborted) {
      showSnapshot();
      showForecast();
      if (standbyDialog.open) {
        if (forecast.days.length) paintStandby();
        else standbyDialog.close();
      }
      scheduleStandby();
    }
  }

  function entryContents(entry, isExample = false) {
    const observation = weatherByDate.get(entry.date);
    const dayWeather = observation
      ? `${e("station")}　${e("low")} ${format(observation.low, "°C")} · ${e("high")} ${format(observation.high, "°C")} · ${e("rainfall")} ${format(observation.rain, "mm")}`
      : e("no_weather_day");
    const entryText = key => isExample ? e(entry[key]) : escapeHTML(entry[key]);
    return `<div class="entry-head"><time datetime="${entry.date}">${entry.date}</time>
      <span class="entry-category">${e(CATEGORIES[entry.category])}</span><strong>${entryText("zone")} · ${entryText("crop")}</strong>
      ${isExample ? "" : `<button class="entry-edit" type="button" data-edit="${escapeHTML(entry.id)}">${e("edit")}</button>`}</div>
      <p class="entry-text">${entryText("note")}</p><p class="entry-weather">${dayWeather}</p>
      ${entry.photo ? `<img class="entry-photo" src="${escapeHTML(entry.photo)}" loading="lazy" alt="${e("photo_alt")}">` : ""}`;
  }

  function paintLatest() {
    const entry = entries.reduce((latest, item) => !latest || item.date > latest.date ? item : latest, null);
    get("#latest-content").innerHTML = entry ? `<article class="entry">${entryContents(entry)}</article>`
      : `<p class="muted">${e("latest_empty")}</p>`;
  }

  function paintEntries(range, simply) {
    const isExample = examples && !entries.length;
    const active = isExample ? exampleEntries(today) : entries;
    const filtered = active.filter(entry => inRange(entry.date, range, season.value)
      && (!zone.value || entry.zone === zone.value) && (!crop.value || entry.crop === crop.value))
      .sort((a, b) => b.date.localeCompare(a.date));
    const toggle = get("#toggle-examples");
    toggle.hidden = entries.length > 0;
    toggle.textContent = t(isExample ? "hide_demo" : "show_demo");
    get("#journal-summary").textContent = `${simply} · ${t(isExample ? "demo_count" : "journal_count", { count: filtered.length })}`;
    const list = get("#journal-entries");
    if (!filtered.length) {
      list.innerHTML = `<div class="empty"><p>${e(entries.length || isExample ? "no_records" : "start_records")}</p>
        <button class="button primary" type="button" data-add>${e("add")}</button></div>`;
      return;
    }

    list.innerHTML = `<ol class="entry-list">${filtered.slice(0, limit).map(entry => (
      `<li class="entry">${entryContents(entry, isExample)}</li>`
    )).join("")}</ol>${filtered.length > limit ? `<button class="button subtle" id="more-entries" type="button">${e("more")}</button>` : ""}`;
  }

  function paintWeather(rows, buckets, context, byWeek) {
    const interval = t(byWeek ? "weekly" : "yearly");
    get("#context-period").textContent = `${context} · ${interval}${t("average")}（°C）`;
    get("#context-chart").innerHTML = chartMarkup(buckets, "mean", t);
    if (page !== "weather") return;

    const stats = statistics(rows);
    const latest = rows.at(-1)?.date;
    get("#weather-period").textContent = `${context} · ${latest ? t("observed_until", { date: latest }) : t("no_weather_period")}`;
    get("#temperature-unit").textContent = `${interval}${t(tempMetric.value)}（°C）`;
    get("#rain-unit").textContent = `${interval}${t("actual_sum")}（mm）`;
    get("#weather-metrics").innerHTML = ["mean", "dtr", "rain"].map(key => {
      const unit = key === "rain" ? "mm" : "°C";
      return `<div class="glass metric"><p>${e(key)}</p><strong>${format(stats[key])} <span>${unit}</span></strong><p class="muted">${e("valid_days", { count: stats[`${key}Days`] })}</p></div>`;
    }).join("");
    get("#temperature-chart").innerHTML = chartMarkup(buckets, tempMetric.value, t);
    get("#rain-chart").innerHTML = chartMarkup(buckets, "rain", t);
    get("#weather-table").innerHTML = buckets.length ? `<div class="table-wrap"><table>
      <thead><tr><th>${e("observation_date")}</th><th>${e("mean_short")}</th><th>${e("short_dtr")}</th><th>${e("rain_short")}</th></tr></thead><tbody>
      ${buckets.map(bucket => `<tr><td>${escapeHTML(bucket.dates)}</td><td>${format(bucket.mean, "°C")}（${e("day_count", { count: bucket.meanDays })}）</td>
        <td>${format(bucket.dtr, "°C")}（${e("day_count", { count: bucket.dtrDays })}）</td><td>${format(bucket.rain, "mm")}（${e("day_count", { count: bucket.rainDays })}）</td></tr>`).join("")}
      </tbody></table></div><p class="muted">${e("table_note")}</p>`
      : `<p class="muted">${e("no_weather_period")}</p>`;
  }

  function render() {
    applyLayout();
    const period = get('input[name="period"]:checked').value;
    const byWeek = period === "months";
    const range = rangeFor(period, today);
    const rangeLabel = byWeek ? t("recent_months") : t("year_range", { start: range.start.slice(0, 4), end: range.end.slice(0, 4) });
    const context = `${rangeLabel}${season.value === "all" ? "" : ` · ${season.selectedOptions[0].textContent}`}`;
    journalPage.hidden = page !== "journal";
    weatherPage.hidden = page !== "weather";
    all(".diary-filter").forEach(label => { label.hidden = page !== "journal"; });
    all(".pages button").forEach(button => button.setAttribute("aria-pressed", String(page === button.dataset.page)));
    refreshFilter(zone, "zone", t("all_zones"));
    refreshFilter(crop, "crop", t("all_crops"));
    if (page === "journal") {
      paintLatest();
      paintEntries(range, context);
    }
    const rows = weather.filter(row => inRange(row.date, range, season.value));
    paintWeather(rows, weatherBuckets(rows, byWeek), context, byWeek);
  }

  function openEntry(id = null) {
    if (dialog.open) return;
    const entry = entries.find(entry => entry.id === id);
    const context = entry ?? entries[0];
    editingId = entry?.id || null;
    message.textContent = "";
    form.reset();
    field("date").value = entry?.date || today;
    if (entry) {
      field("category").value = entry.category;
      field("note").value = entry.note;
    }
    for (const [fieldName, listId] of [["zone", "#known-zones"], ["crop", "#known-crops"]]) {
      if (context) field(fieldName).value = context[fieldName];
      const values = [...new Set(entries.map(entry => entry[fieldName]))];
      get(listId).replaceChildren(...values.map(value => new Option(value, value)));
    }
    get("#entry-prefill").hidden = Boolean(entry) || !context;
    get("#entry-title").textContent = t(entry ? "edit_entry" : "add");
    dialog.showModal();
  }

  on(root, "click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.page) {
      page = button.dataset.page;
      render();
      if (!button.closest(".pages")) {
        get(`.pages [data-page="${page}"]`).focus({ preventScroll: true });
        filters.scrollIntoView({ block: "start" });
      }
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

  on(get("#open-settings"), "click", () => settingsDialog.showModal());
  on(get("#close-settings"), "click", () => settingsDialog.close());
  on(layoutSettings, "change", event => {
    preferences.layout = event.target.value;
    applyLayout();
    savePreferences();
  });
  on(forecastToggle, "click", () => {
    forecastExpanded = !forecastExpanded;
    showForecast();
  });
  on(standbyPreview, "click", openStandby);
  on(standbyPause, "click", () => setStandbyPaused(standbyDialog.dataset.paused !== "true"));
  on(get("#close-standby"), "click", () => standbyDialog.close());
  on(autoStandby, "change", () => {
    preferences.autoStandby = autoStandby.checked;
    restartStandby();
    savePreferences();
  });
  for (const modal of [...otherDialogs, standbyDialog]) on(modal, "close", restartStandby);
  for (const event of ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "input", "focusin"]) {
    on(document, event, markActivity, { capture: true, passive: true });
  }
  on(language, "change", () => {
    preferences.language = language.value;
    applyLanguage();
    showSnapshot();
    showForecast();
    render();
    savePreferences();
  });
  on(textSize, "change", () => {
    preferences.textSize = Number(textSize.value);
    applyTextSize();
    savePreferences();
  });

  if (share?.url && share.qr) {
    const shareButton = get("#share-site");
    const shareUrl = get("#share-url");
    const shareMessage = get("#share-message");
    shareUrl.href = share.url;
    shareUrl.textContent = share.url;
    get("#share-qr").src = share.qr;
    get("#download-share").href = share.qr;
    shareButton.hidden = false;
    on(shareButton, "click", () => {
      shareMessage.textContent = "";
      shareDialog.showModal();
    });
    on(get("#close-share"), "click", () => shareDialog.close());
    on(get("#copy-share"), "click", async () => {
      try {
        await navigator.clipboard.writeText(share.url);
        shareMessage.textContent = t("share_copied");
      } catch {
        shareMessage.textContent = t("share_copy_fallback");
      }
    });
  }

  const submit = get('#entry-form button[type="submit"]');
  on(get("#clear-entry-context"), "click", () => {
    field("zone").value = "";
    field("crop").value = "";
    field("zone").focus();
    get("#entry-prefill").hidden = true;
  });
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
      if (!validEntry(entry, today)) throw new Error("entry_invalid");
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
      notify(t("entry_saved"));
    } catch (error) {
      const errorKey = error.name === "QuotaExceededError" ? "quota_error" : error.message;
      message.textContent = t(Object.hasOwn(messages, errorKey) ? errorKey : "storage_unavailable");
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
      if (file.size > 8 * 1024 * 1024) throw new Error("Backup exceeds 8 MB");
      const backup = JSON.parse(await file.text());
      if (backup?.version !== 1 || !Array.isArray(backup.entries)
        || !backup.entries.every(entry => validEntry(entry, today))) throw new Error("Invalid backup format");
      const merged = new Map(readJournal(today).map(entry => [entry.id, entry]));
      const before = merged.size;
      for (const entry of backup.entries) if (!merged.has(entry.id)) merged.set(entry.id, entry);
      const next = [...merged.values()];
      saveJournal(next);
      entries = next;
      examples = false;
      render();
      notify(t("backup_imported", { count: entries.length - before }));
    } catch {
      notify(t("backup_error"));
    } finally {
      event.target.value = "";
    }
  });

  on(window, "storage", event => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try { entries = readJournal(today); render(); }
    catch { notify(t("journal_other_tab_error")); }
  });
  applyLanguage();
  applyTextSize();
  showSnapshot();
  render();
  on(document, "visibilitychange", () => {
    if (document.hidden && standbyDialog.open) standbyDialog.close();
    restartStandby();
    refreshForecast();
  });
  const forecastTimer = setInterval(refreshForecast, FORECAST_REFRESH);
  refreshForecast();
  return () => {
    controller.abort();
    clearTimeout(noticeTimer);
    clearTimeout(standbyTimer);
    clearInterval(forecastTimer);
    for (const modal of [...otherDialogs, standbyDialog]) if (modal.open) modal.close();
  };
}
