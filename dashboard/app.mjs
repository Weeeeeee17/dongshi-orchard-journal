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
const PRACTICE_SCENARIOS = {
  "warm-night": { high: 30, low: 24.5, prompt: "practice_warm_night_prompt" },
  heat: { high: 36.2, low: 25, prompt: "practice_heat_prompt" },
  cold: { high: 23.6, low: 9.4, prompt: "practice_cold_prompt" },
};
const TAIPEI_OFFSET = 8 * 60 * 60 * 1000;
const FORECAST_REFRESH = 15 * 60 * 1000;
const VOICE_DURATION = 45_000;
const VOICE_MAX_BYTES = 480_000;
const VOICE_FORMATS = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/ogg;codecs=opus"];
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
      autoForecast: (stored?.autoForecast ?? stored?.autoStandby) !== false,
    };
  } catch {
    return { language: "zh", textSize: 100, layout: "patrol", autoForecast: true };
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

function dailyTemperatureRange({ high, low }) {
  return numeric(high) && numeric(low) && high >= low ? high - low : null;
}

function statistics(rows) {
  const means = rows.map(({ mean }) => mean).filter(numeric);
  const differences = rows.map(dailyTemperatureRange).filter(numeric);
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

function climateYears(rows, today) {
  if (!rows.length) return [];
  const groups = new Map();
  for (const row of rows) {
    const year = row.date.slice(0, 4);
    if (!groups.has(year)) groups.set(year, []);
    groups.get(year).push(row);
  }
  const firstYear = Number(rows[0].date.slice(0, 4));
  const lastYear = Number(rows.at(-1).date.slice(0, 4));
  return Array.from({ length: lastYear - firstYear + 1 }, (_, index) => {
    const year = String(firstYear + index);
    const days = groups.get(year) || [];
    const yearly = statistics(days);
    const autumn = statistics(days.filter(row => row.date >= `${year}-09-01` && row.date < `${year}-12-01`));
    const summerHighs = days.filter(row => row.date >= `${year}-06-01` && row.date < `${year}-09-01`)
      .map(row => row.high).filter(numeric);
    const nextYear = `${Number(year) + 1}-01-01`;
    const yearDays = (midnight(nextYear) - midnight(`${year}-01-01`)) / 86_400_000;
    return {
      label: year, dates: year, yearDays,
      annualMean: today >= nextYear && yearly.meanDays >= yearDays * 0.9 ? yearly.mean : null,
      meanDays: yearly.meanDays,
      autumnRange: today >= `${year}-12-01` && autumn.dtrDays >= 91 * 0.9 ? autumn.dtr : null,
      autumnDays: autumn.dtrDays,
      summerHeat: today >= `${year}-09-01` && summerHighs.length >= 92 * 0.9
        ? summerHighs.filter(high => high >= 35).length : null,
      summerDays: summerHighs.length,
    };
  });
}

function chartMarkup(points, metric, t) {
  const bars = metric === "rain" || metric === "summerHeat";
  const unit = metric === "rain" ? "mm" : metric === "summerHeat" ? t("days_unit") : "°C";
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

function validVoice(value) {
  return typeof value === "string" && value.length <= Math.ceil(VOICE_MAX_BYTES / 3) * 4 + 32
    && /^data:audio\/(webm|mp4|ogg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(value);
}

function validEntry(entry, today) {
  const audio = entry?.audio ?? "";
  return entry && typeof entry.id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(entry.id)
    && typeof entry.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    && numeric(midnight(entry.date)) && iso(midnight(entry.date)) === entry.date && entry.date <= today
    && typeof entry.category === "string" && Object.hasOwn(CATEGORIES, entry.category)
    && [entry.zone, entry.crop].every(value => typeof value === "string" && value.trim().length > 0 && value.length <= 40)
    && typeof entry.note === "string" && entry.note.length <= 1200 && (entry.note.trim() || audio)
    && (audio === "" || validVoice(audio))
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

function voiceData(chunks, mimeType) {
  const blob = new Blob(chunks, { type: mimeType.split(";")[0].trim() });
  if (!blob.size) return Promise.reject(new Error("voice_empty"));
  if (blob.size > VOICE_MAX_BYTES) return Promise.reject(new Error("voice_too_large"));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => validVoice(reader.result) ? resolve(reader.result) : reject(new Error("voice_record_error"));
    reader.onerror = () => reject(new Error("voice_record_error"));
    reader.readAsDataURL(blob);
  });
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
  const [today, observations, hero, messages, share, forecastImages] = data;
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
  const climate = climateYears(weather.filter(row => row.date <= today), today);
  const controller = new AbortController();
  const on = (target, type, handler) => target.addEventListener(type, handler, { signal: controller.signal });
  const language = get("#language-select");
  const textSize = get("#text-size-select");
  const layoutSettings = get(".layout-settings");
  const main = get("main");
  const overview = get("#home-overview");
  const forecastPanel = get("#forecast-panel");
  const forecastToggle = get("#forecast-toggle");
  const forecastPause = get("#forecast-pause");
  const autoForecast = get("#auto-forecast");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const latestEntry = get("#latest-entry");
  const filters = get("#filters");
  const journalPage = get("#journal-page");
  const weatherPage = get("#weather-page");
  const climateDetails = get("#climate-details");
  const season = get("#season");
  const zone = get("#zone-filter");
  const crop = get("#crop-filter");
  const tempMetric = get("#temperature-metric");
  const dialog = get("#entry-dialog");
  const practiceDialog = get("#practice-dialog");
  const practiceForm = get("#practice-form");
  const practiceField = name => practiceForm.elements.namedItem(name);
  const practiceScenario = practiceField("scenario");
  const practiceHigh = practiceField("high");
  const practiceLow = practiceField("low");
  const practiceResult = get("#practice-result");
  const settingsDialog = get("#settings-dialog");
  const shareSettings = get("#share-settings");
  const form = get("#entry-form");
  const message = get("#form-message");
  const field = name => form.elements.namedItem(name);
  const note = field("note");
  const submit = get('#entry-form button[type="submit"]');
  const recordButton = get("#record-note");
  const dictateButton = get("#dictate-note");
  const removeVoice = get("#remove-voice");
  const voicePreview = get("#voice-preview");
  const voicePlayer = voicePreview.querySelector("audio");
  const voiceStatus = get("#voice-status");
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canRecord = Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);
  let entries = [];
  let page = "journal";
  let limit = 12;
  let editingId = null;
  let examples = false;
  let noticeTimer;
  let requestedAt = 0;
  let forecast = null;
  let forecastExpanded = false;
  let forecastPaused = false;
  let saving = false;
  let draftAudio = "";
  let voiceSession = null;

  for (const [property, image] of [["--hero-image", hero], ["--forecast-day-image", forecastImages?.day], ["--forecast-night-image", forecastImages?.night]]) {
    if (image?.startsWith("data:image/webp;base64,")) root.style.setProperty(property, `url(${image})`);
  }
  field("date").max = today;
  field("date").min = "1900-01-01";
  language.value = preferences.language;
  textSize.value = preferences.textSize;
  autoForecast.checked = preferences.autoForecast;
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
    const layout = page === "journal" ? preferences.layout : "history";
    if (root.dataset.layout === layout) return;
    root.dataset.layout = layout;
    get("#quick-entry").hidden = layout !== "patrol";
    get("#latest-actions").hidden = layout === "patrol" || layout === "history";
    latestEntry.hidden = layout === "history";
    if (layout === "history") {
      main.append(filters, weatherPage, overview, latestEntry, journalPage);
    } else if (layout === "journal-first") {
      main.append(latestEntry, filters, journalPage, overview, weatherPage);
    } else {
      main.append(overview, latestEntry, filters, journalPage, weatherPage);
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
    const canPlay = preferences.autoForecast && !reducedMotion.matches;
    const marquee = canPlay && !forecastExpanded;
    const compactList = !canPlay && root.dataset.layout === "weather-first";
    const collapsed = compactList && !forecastExpanded;
    const live = forecast?.live;
    forecastPanel.dataset.sky = !forecast ? "loading" : live?.isDay === false ? "night" : sky(live?.code)[1];
    forecastPause.hidden = !hasForecast || !marquee;
    forecastToggle.hidden = !hasForecast || !(canPlay || compactList);
    forecastToggle.textContent = canPlay ? t(marquee ? "forecast_show_list" : "forecast_show_marquee")
      : t(collapsed ? "forecast_expand" : "forecast_collapse");
    if (compactList) forecastToggle.setAttribute("aria-expanded", String(!collapsed));
    else forecastToggle.removeAttribute("aria-expanded");
    syncForecastMotion();
    if (!hasForecast) {
      panel.innerHTML = `<p>${e(forecast ? "forecast_unavailable" : "forecast_loading")}</p>`;
      return;
    }
    const cards = forecast.days.map((day, index) => forecastCard(day, collapsed && index >= 3)).join("");
    const list = `<ol class="forecast-days" role="list">${cards}</ol>`;
    panel.innerHTML = marquee ? `<div class="forecast-track">${list}
      <ol class="forecast-days" aria-hidden="true">${cards}</ol></div>` : list;
  }

  function syncForecastMotion() {
    forecastPanel.dataset.paused = String(forecastPaused || document.hidden);
    forecastPause.textContent = t(forecastPaused ? "forecast_resume" : "forecast_pause");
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
    }
  }

  function entryContents(entry, isExample = false) {
    const observation = weatherByDate.get(entry.date);
    const dayWeather = observation
      ? `${e("station")}　${e("low")} ${format(observation.low, "°C")} · ${e("high")} ${format(observation.high, "°C")}
        · ${e("short_dtr")} ${format(dailyTemperatureRange(observation), "°C")} · ${e("rainfall")} ${format(observation.rain, "mm")}`
      : e("no_weather_day");
    const entryText = key => isExample ? e(entry[key]) : escapeHTML(entry[key]);
    return `<div class="entry-head"><time datetime="${entry.date}">${entry.date}</time>
      <span class="entry-category">${e(CATEGORIES[entry.category])}</span><strong>${entryText("zone")} · ${entryText("crop")}</strong>
      ${isExample ? "" : `<button class="entry-edit" type="button" data-edit="${escapeHTML(entry.id)}">${e("edit")}</button>`}</div>
      ${entry.note ? `<p class="entry-text">${entryText("note")}</p>` : ""}<p class="entry-weather">${dayWeather}</p>
      ${entry.audio ? `<audio class="entry-audio" controls preload="none" aria-label="${e("voice_heading")}" src="${escapeHTML(entry.audio)}"></audio>` : ""}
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

  function paintClimate() {
    get("#climate-period").textContent = latestObservation
      ? t("climate_period", { start: weather[0].date, end: latestObservation.date })
      : t("no_weather_period");
    for (const metric of ["annualMean", "autumnRange", "summerHeat"]) {
      get(`#climate-${metric}-chart`).innerHTML = chartMarkup(climate, metric, t);
    }
    const cell = (value, unit, valid, total) =>
      `<td>${format(value, unit)}<small class="climate-coverage">${valid}/${total} ${e("days_unit")}</small></td>`;
    get("#climate-table").innerHTML = climate.length ? `<div class="table-wrap"><table>
      <thead><tr><th scope="col">${e("climate_year")}</th><th scope="col">${e("annualMean")}</th>
      <th scope="col">${e("autumnRange")}</th><th scope="col">${e("summerHeat")}</th></tr></thead>
      <tbody>${climate.map(year => `<tr><th scope="row">${year.label}</th>
        ${cell(year.annualMean, "°C", year.meanDays, year.yearDays)}
        ${cell(year.autumnRange, "°C", year.autumnDays, 91)}
        ${cell(year.summerHeat, e("days_unit"), year.summerDays, 92)}</tr>`).join("")}</tbody>
      </table></div>` : "";
  }

  function paintWeather(rows, buckets, context, byWeek) {
    const interval = t(byWeek ? "weekly" : "yearly");
    get("#context-period").textContent = `${context} · ${interval}${t("average")}（°C）`;
    get("#context-chart").innerHTML = chartMarkup(buckets, "mean", t);
    if (page !== "weather") return;
    if (climateDetails.open) paintClimate();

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
    const showPartner = page === "assistant";
    get("#partner-page").hidden = !showPartner;
    overview.hidden = showPartner;
    filters.hidden = showPartner;
    const partnerFrame = get("#partner-frame");
    if (showPartner && !partnerFrame.hasAttribute("src")) partnerFrame.src = get("#partner-link").href;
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

  function showVoiceStatus(key) {
    voiceStatus.textContent = key ? t(key) : "";
  }

  function refreshVoiceButtons() {
    for (const [button, kind, available] of [[recordButton, "record", canRecord], [dictateButton, "dictate", Boolean(Recognition)]]) {
      const active = voiceSession?.kind === kind;
      button.hidden = !available;
      button.disabled = saving || Boolean(voiceSession && (!active || voiceSession.stopping));
      button.dataset.active = String(active);
      button.textContent = t(active ? `voice_stop_${kind}` : `voice_${kind}`);
    }
    get("#voice-record-hint").hidden = !canRecord;
    get("#voice-dictate-hint").hidden = !Recognition;
    removeVoice.disabled = submit.disabled = saving || Boolean(voiceSession);
  }

  function setDraftAudio(audio) {
    draftAudio = audio;
    note.required = !audio;
    voicePreview.hidden = !audio;
    if (audio) voicePlayer.src = audio;
    else if (voicePlayer.hasAttribute("src")) {
      voicePlayer.pause();
      voicePlayer.removeAttribute("src");
      voicePlayer.load();
    }
  }

  function finishVoice(session, status) {
    if (!session || voiceSession !== session) return;
    voiceSession = null;
    clearTimeout(session.timer);
    try { session.release?.(); } catch { /* The capture may already have ended. */ }
    refreshVoiceButtons();
    showVoiceStatus(status);
  }

  function beginVoice(kind) {
    voicePlayer.pause();
    voiceSession = { kind };
    refreshVoiceButtons();
    showVoiceStatus("voice_waiting");
    return voiceSession;
  }

  function stopVoice() {
    const session = voiceSession;
    if (!session || session.stopping) return;
    if (!session.stop) {
      finishVoice(session);
      return;
    }
    session.stopping = true;
    clearTimeout(session.timer);
    refreshVoiceButtons();
    showVoiceStatus("voice_processing");
    const failure = session.kind === "record" ? "voice_record_error" : "voice_dictate_error";
    session.timer = setTimeout(() => finishVoice(session, failure), 5000);
    try { session.stop(); } catch { finishVoice(session, failure); }
  }

  async function startRecording() {
    const session = beginVoice("record");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const disconnect = () => stream.getTracks().forEach(track => track.stop());
      if (voiceSession !== session || !dialog.open) {
        disconnect();
        return;
      }
      session.release = disconnect;
      const mimeType = VOICE_FORMATS.find(format => MediaRecorder.isTypeSupported?.(format));
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
      const chunks = [];
      session.stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
      session.release = () => {
        try { session.stop(); } finally { disconnect(); }
      };
      on(recorder, "dataavailable", event => { if (event.data.size) chunks.push(event.data); });
      on(recorder, "error", () => finishVoice(session, "voice_record_error"));
      on(recorder, "stop", async () => {
        disconnect();
        try {
          if (voiceSession !== session || !dialog.open) return;
          const audio = await voiceData(chunks, chunks[0]?.type || recorder.mimeType || mimeType || "");
          if (voiceSession !== session || !dialog.open) return;
          setDraftAudio(audio);
          finishVoice(session, "voice_recorded");
        } catch (error) {
          finishVoice(session, ["voice_empty", "voice_too_large"].includes(error.message) ? error.message : "voice_record_error");
        }
      });
      recorder.start();
      showVoiceStatus("voice_recording");
      session.timer = setTimeout(stopVoice, VOICE_DURATION);
    } catch (error) {
      finishVoice(session, error.name === "NotAllowedError" ? "voice_allow_mic" : "voice_record_error");
    }
  }

  function startDictation() {
    const session = beginVoice("dictate");
    try {
      const recognition = new Recognition();
      recognition.lang = "zh-TW";
      recognition.continuous = true;
      session.stop = () => recognition.stop();
      session.release = () => recognition.abort();
      on(recognition, "start", () => { if (voiceSession === session && !session.stopping) showVoiceStatus("voice_dictating"); });
      on(recognition, "result", event => {
        if (voiceSession !== session || !dialog.open) return;
        const text = Array.from(event.results).slice(event.resultIndex).filter(result => result.isFinal)
          .map(result => result[0].transcript.trim()).filter(Boolean).join("");
        if (!text) return;
        note.value = [note.value.trimEnd(), text].filter(Boolean).join("\n").slice(0, note.maxLength);
        session.result = note.value.length >= note.maxLength ? "voice_text_limit" : "voice_transcribed";
        if (session.result === "voice_text_limit") stopVoice();
      });
      on(recognition, "error", event => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") finishVoice(session, "voice_allow_mic");
        else finishVoice(session, event.error === "no-speech" ? "voice_empty" : "voice_dictate_error");
      });
      on(recognition, "end", () => finishVoice(session, session.result || "voice_empty"));
      recognition.start();
      session.timer = setTimeout(stopVoice, VOICE_DURATION);
    } catch {
      finishVoice(session, "voice_dictate_error");
    }
  }

  function openEntry(id = null) {
    if (dialog.open) return;
    finishVoice(voiceSession);
    const entry = entries.find(entry => entry.id === id);
    const context = entry ?? entries[0];
    editingId = entry?.id || null;
    message.textContent = "";
    form.reset();
    setDraftAudio(entry?.audio || "");
    refreshVoiceButtons();
    showVoiceStatus(canRecord || Recognition ? "" : "voice_unsupported");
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

  function clearPracticeResult() {
    practiceLow.setCustomValidity("");
    practiceResult.hidden = true;
  }

  function applyPracticeScenario() {
    const { high, low } = PRACTICE_SCENARIOS[practiceScenario.value];
    practiceHigh.value = high;
    practiceLow.value = low;
    clearPracticeResult();
  }

  on(practiceForm, "input", clearPracticeResult);
  on(practiceScenario, "change", applyPracticeScenario);
  on(practiceForm, "submit", event => {
    event.preventDefault();
    const high = practiceHigh.valueAsNumber;
    const low = practiceLow.valueAsNumber;
    const difference = dailyTemperatureRange({ high, low });
    if (difference === null) {
      practiceLow.setCustomValidity(t("practice_invalid_range"));
      practiceLow.reportValidity();
      return;
    }
    const scenarioName = practiceScenario.selectedOptions[0].textContent;
    get("#practice-result-weather").textContent = [
      scenarioName,
      `${t("high")} ${format(high, "°C")}`,
      `${t("low")} ${format(low, "°C")}`,
      `${t("short_dtr")} ${format(difference, "°C")}`,
    ].join(" · ");
    get("#practice-result-prompt").textContent = t(PRACTICE_SCENARIOS[practiceScenario.value].prompt);
    const observation = practiceField("note").value.trim();
    const resultNote = get("#practice-result-note");
    resultNote.textContent = observation ? `${t("entry_note")}：${observation}` : "";
    resultNote.hidden = !observation;
    practiceResult.hidden = false;
  });
  on(get("#close-practice"), "click", () => practiceDialog.close());
  on(climateDetails, "toggle", () => { if (climateDetails.open) paintClimate(); });
  on(get("#open-climate"), "click", () => {
    climateDetails.open = true;
    get("#climate-title").focus({ preventScroll: true });
    climateDetails.scrollIntoView({ block: "start" });
  });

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
    if (button.matches("[data-add]")) openEntry();
    if (button.matches("[data-practice]")) {
      practiceForm.reset();
      applyPracticeScenario();
      practiceDialog.showModal();
    }
    if (button.dataset.edit) openEntry(button.dataset.edit);
    if (button.id === "cancel-entry" && !saving) dialog.close();
    if (button.id === "toggle-examples") { examples = !examples; render(); }
    if (button.id === "more-entries") { limit += 12; render(); }
  });

  on(root, "change", event => {
    if (event.target.matches('input[name="period"], #season, #zone-filter, #crop-filter, #temperature-metric')) {
      limit = 12;
      render();
    }
  });

  on(get("#open-settings"), "click", () => {
    shareSettings.open = false;
    settingsDialog.showModal();
  });
  on(get("#close-settings"), "click", () => settingsDialog.close());
  on(layoutSettings, "change", event => {
    preferences.layout = event.target.value;
    applyLayout();
    savePreferences();
  });
  on(forecastToggle, "click", () => {
    forecastExpanded = !forecastExpanded;
    if (!forecastExpanded) forecastPaused = false;
    showForecast();
  });
  on(forecastPause, "click", () => {
    forecastPaused = !forecastPaused;
    syncForecastMotion();
  });
  on(autoForecast, "change", () => {
    preferences.autoForecast = autoForecast.checked;
    forecastExpanded = false;
    forecastPaused = false;
    showForecast();
    savePreferences();
  });
  on(reducedMotion, "change", showForecast);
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
    const shareUrl = get("#share-url");
    const shareMessage = get("#share-message");
    shareUrl.href = share.url;
    shareUrl.textContent = share.url;
    get("#share-qr").src = share.qr;
    get("#download-share").href = share.qr;
    shareSettings.hidden = false;
    on(shareSettings, "toggle", () => { shareMessage.textContent = ""; });
    on(get("#copy-share"), "click", async () => {
      try {
        await navigator.clipboard.writeText(share.url);
        shareMessage.textContent = t("share_copied");
      } catch {
        shareMessage.textContent = t("share_copy_fallback");
      }
    });
  }

  on(recordButton, "click", () => { if (voiceSession) stopVoice(); else startRecording(); });
  on(dictateButton, "click", () => { if (voiceSession) stopVoice(); else startDictation(); });
  on(removeVoice, "click", () => {
    setDraftAudio("");
    showVoiceStatus("");
    note.focus();
  });
  on(get("#clear-entry-context"), "click", () => {
    field("zone").value = "";
    field("crop").value = "";
    field("zone").focus();
    get("#entry-prefill").hidden = true;
  });
  on(dialog, "close", () => {
    if (dialog.open) return;
    finishVoice(voiceSession);
    setDraftAudio("");
  });
  on(dialog, "cancel", event => { if (saving) event.preventDefault(); });
  on(form, "submit", async event => {
    event.preventDefault();
    if (saving || voiceSession) return;
    message.textContent = "";
    saving = true;
    refreshVoiceButtons();
    const fields = new FormData(form);
    const id = editingId || crypto.randomUUID();
    const entry = { id };
    for (const name of ["date", "category", "zone", "crop", "note"]) entry[name] = String(fields.get(name)).trim();
    if (draftAudio) entry.audio = draftAudio;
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
      saving = false;
      refreshVoiceButtons();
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
    syncForecastMotion();
    refreshForecast();
  });
  const forecastTimer = setInterval(refreshForecast, FORECAST_REFRESH);
  refreshForecast();
  return () => {
    finishVoice(voiceSession);
    controller.abort();
    clearTimeout(noticeTimer);
    clearInterval(forecastTimer);
    for (const modal of [dialog, practiceDialog, settingsDialog]) if (modal.open) modal.close();
  };
}
