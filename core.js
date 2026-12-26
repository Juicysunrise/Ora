/*
 * PrayerCore — pure settings, calculation, and time-selection helpers.
 * Uses the untouched PrayTime library; holds no DOM references.
 * Classic script so the app keeps working from file:// with no build step.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./praytime.js").PrayTime);
  } else {
    var PT = root.PrayTime || (typeof PrayTime !== "undefined" ? PrayTime : null);
    root.PrayerCore = factory(PT);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (PrayTime) {
  "use strict";

  var ENTRY_KEYS = ["fajr", "sunrise", "dhuhr", "asr", "sunset", "maghrib", "isha", "midnight"];
  var PRAYER_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  var DISPLAY_NAMES = {
    fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", asr: "Asr",
    sunset: "Sunset", maghrib: "Maghrib", isha: "Isha", midnight: "Midnight"
  };
  var METHODS = ["MWL", "ISNA", "Egypt", "Makkah", "Karachi", "Tehran", "Jafari", "France", "Russia", "Singapore"];
  var METHOD_INFO = {
    MWL: { name: "Muslim World League", detail: "Fajr 18° · Isha 17°" },
    ISNA: { name: "Islamic Society of North America", detail: "Fajr 15° · Isha 15°" },
    Egypt: { name: "Egyptian General Authority of Survey", detail: "Fajr 19.5° · Isha 17.5°" },
    Makkah: { name: "Umm al-Qura University, Makkah", detail: "Fajr 18.5° · Isha 90 min after Maghrib" },
    Karachi: { name: "University of Islamic Sciences, Karachi", detail: "Fajr 18° · Isha 18°" },
    Tehran: { name: "Institute of Geophysics, University of Tehran", detail: "Fajr 17.7° · Isha 17° · Maghrib 4.5°" },
    Jafari: { name: "Shia Ithna-Ashari, Leva Institute, Qum", detail: "Fajr 16° · Isha 14° · Maghrib 4°" },
    France: { name: "Union des Organisations Islamiques de France", detail: "Fajr 12° · Isha 12°" },
    Russia: { name: "Spiritual Administration of Muslims of Russia", detail: "Fajr 16° · Isha 15°" },
    Singapore: { name: "Majlis Ugama Islam Singapura", detail: "Fajr 20° · Isha 18°" }
  };
  var FORMATS = ["24h", "12h"];
  var THEMES = ["system", "light", "dark"];
  var FALLBACK_SETTINGS = { method: "MWL", latitude: 0, longitude: 0, timezone: "UTC", format: "24h", label: "", theme: "system" };
  var FALLBACK_TIMEZONES = [
    "UTC", "Asia/Tehran", "Asia/Baghdad", "Asia/Kabul", "Asia/Karachi", "Asia/Kathmandu", "Asia/Dhaka",
    "Asia/Riyadh", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Kuala_Lumpur", "Asia/Jakarta",
    "Asia/Istanbul", "Asia/Jerusalem", "Asia/Beirut", "Asia/Damascus", "Asia/Amman", "Asia/Baku", "Asia/Tbilisi",
    "Asia/Yerevan", "Asia/Tashkent", "Asia/Almaty", "Asia/Bishkek", "Asia/Dushanbe", "Asia/Ashgabat",
    "Asia/Tokyo", "Asia/Seoul", "Asia/Shanghai", "Asia/Hong_Kong", "Asia/Bangkok", "Asia/Manila",
    "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Paris", "Europe/Berlin", "Europe/Madrid",
    "Europe/Rome", "Europe/Amsterdam", "Europe/Brussels", "Europe/Vienna", "Europe/Zurich", "Europe/Prague",
    "Europe/Warsaw", "Europe/Budapest", "Europe/Athens", "Europe/Bucharest", "Europe/Stockholm", "Europe/Oslo",
    "Europe/Copenhagen", "Europe/Helsinki", "Europe/Kyiv", "Europe/Moscow", "Africa/Cairo", "Africa/Casablanca",
    "Africa/Algiers", "Africa/Tunis", "Africa/Tripoli", "Africa/Khartoum", "Africa/Lagos", "Africa/Nairobi",
    "Africa/Johannesburg", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
    "America/Toronto", "America/Vancouver", "America/Mexico_City", "America/Sao_Paulo", "America/Argentina/Buenos_Aires",
    "Australia/Sydney", "Australia/Melbourne", "Australia/Perth", "Pacific/Auckland", "Pacific/Kiritimati", "Pacific/Honolulu"
  ];

  var formatterCache = {};

  function pad2(n) { return String(n).padStart(2, "0"); }
  function dateKey(date) { return date[0] + "-" + pad2(date[1]) + "-" + pad2(date[2]); }
  function shiftDate(date, days) {
    var d = new Date(Date.UTC(date[0], date[1] - 1, date[2] + days));
    return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
  }

  function formatterFor(timezone) {
    if (!formatterCache[timezone]) {
      formatterCache[timezone] = new Intl.DateTimeFormat("en-US", {
        timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit"
      });
    }
    return formatterCache[timezone];
  }

  /** Civil date [year, month, day] for an instant in an IANA timezone, plus offsetDays. */
  function calendarDate(nowMs, timezone, offsetDays) {
    var parts = formatterFor(timezone).formatToParts(new Date(nowMs));
    var y = 0, m = 0, d = 0;
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type === "year") y = Number(parts[i].value);
      else if (parts[i].type === "month") m = Number(parts[i].value);
      else if (parts[i].type === "day") d = Number(parts[i].value);
    }
    if (offsetDays) return shiftDate([y, m, d], offsetDays);
    return [y, m, d];
  }

  function isValidTimezone(timezone) {
    if (typeof timezone !== "string" || !timezone) return false;
    try {
      formatterFor(timezone).format(new Date(0));
      return true;
    } catch (err) {
      return false;
    }
  }

  function createCalculator(settings, format) {
    return new PrayTime(settings.method)
      .location([settings.latitude, settings.longitude])
      .timezone(settings.timezone)
      .format(format || settings.format);
  }

  function dayTimes(settings, date, format) {
    return createCalculator(settings, format).times(date);
  }

  function coerceCoordinate(value) {
    if (typeof value === "number") return isFinite(value) ? value : null;
    if (typeof value !== "string") return null;
    var s = value.trim();
    if (!s) return null;
    s = s.replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); })
      .replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
      .replace(/[\u066B\u066C,]/g, ".");
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function cleanLabel(value) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  }

  /**
   * Validate a full candidate settings object over defaults.
   * Returns { ok, settings, errors } where errors is keyed by field name.
   */
  function validateSettings(candidate, defaults) {
    var src = Object.assign({}, defaults || FALLBACK_SETTINGS, candidate || {});
    var base = Object.assign({}, FALLBACK_SETTINGS, defaults || {});
    var errors = {};
    var settings = {
      method: base.method,
      latitude: base.latitude,
      longitude: base.longitude,
      timezone: base.timezone,
      format: base.format,
      label: base.label,
      theme: base.theme || "system"
    };

    if (METHODS.indexOf(src.method) !== -1) settings.method = src.method;
    else errors.method = "Choose a supported calculation method.";

    var lat = coerceCoordinate(src.latitude);
    if (lat === null || lat < -90 || lat > 90) errors.latitude = "Enter a latitude between −90 and 90.";
    else settings.latitude = lat;

    var lon = coerceCoordinate(src.longitude);
    if (lon === null || lon < -180 || lon > 180) errors.longitude = "Enter a longitude between −180 and 180.";
    else settings.longitude = lon;

    if (isValidTimezone(src.timezone)) settings.timezone = src.timezone;
    else errors.timezone = "Choose a valid timezone.";

    if (FORMATS.indexOf(src.format) !== -1) settings.format = src.format;
    else errors.format = "Choose 12-hour or 24-hour time.";

    var label = cleanLabel(src.label);
    if (label.length > 40) errors.label = "Keep the label to 40 characters or fewer.";
    else settings.label = label;

    var theme = src.theme === undefined || src.theme === null || src.theme === "" ? "system" : src.theme;
    if (THEMES.indexOf(theme) !== -1) settings.theme = theme;
    else errors.theme = "Choose System, Light, or Dark appearance.";

    return { ok: Object.keys(errors).length === 0, settings: settings, errors: errors };
  }

  /**
   * Merge saved overrides over defaults, rejecting invalid fields individually.
   * If the defaults themselves are invalid, returns ok:false with errors.
   */
  function mergeStoredSettings(defaults, stored) {
    var baseResult = validateSettings(defaults || {}, FALLBACK_SETTINGS);
    if (!baseResult.ok) return { ok: false, settings: null, errors: baseResult.errors, rejected: [] };
    var base = baseResult.settings;
    var out = Object.assign({}, base);
    var rejected = [];
    if (!stored || typeof stored !== "object") return { ok: true, settings: out, errors: {}, rejected: rejected };
    ["method", "latitude", "longitude", "timezone", "format", "label", "theme"].forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(stored, key)) return;
      var trial = Object.assign({}, base);
      trial[key] = stored[key];
      var res = validateSettings(trial, base);
      if (res.ok) out[key] = res.settings[key];
      else rejected.push(key);
    });
    return { ok: true, settings: out, errors: {}, rejected: rejected };
  }

  /**
   * Previous and next prayer around `nowMs`, considering yesterday/today/tomorrow.
   * Mirrors the original app's rule: a prayer exactly at `now` is no longer "next".
   * Invalid timestamps (high-latitude library edge cases) are skipped.
   */
  function adjacentPrayers(settings, nowMs, todayDate) {
    var prev = null, next = null;
    var today = todayDate || calendarDate(nowMs, settings.timezone, 0);
    [-1, 0, 1].forEach(function (offset) {
      var date = shiftDate(today, offset);
      var raw = dayTimes(settings, date, "x");
      PRAYER_KEYS.forEach(function (key, order) {
        var ts = raw[key];
        if (typeof ts !== "number" || !isFinite(ts)) return;
        var item = { key: key, ts: ts, date: date, order: order };
        if (ts <= nowMs) {
          if (!prev || ts > prev.ts || (ts === prev.ts && order > prev.order)) prev = item;
        }
        if (ts > nowMs) {
          if (!next || ts < next.ts || (ts === next.ts && order < next.order)) next = item;
        }
      });
    });
    return {
      prev: prev ? { key: prev.key, ts: prev.ts, date: prev.date } : null,
      next: next ? { key: next.key, ts: next.ts, date: next.date } : null
    };
  }

  /** Build the full view model for an instant. Returns { ok:false, error:"calculation" } on invalid data. */
  function buildView(settings, nowMs) {
    var today, displayToday, rawToday;
    try {
      today = calendarDate(nowMs, settings.timezone, 0);
      displayToday = dayTimes(settings, today, settings.format);
      rawToday = dayTimes(settings, today, "x");
    } catch (err) {
      return { ok: false, error: "calculation" };
    }

    var entries = [];
    var invalid = false;
    ENTRY_KEYS.forEach(function (key, index) {
      var ts = rawToday[key];
      var display = displayToday[key];
      if (typeof ts !== "number" || !isFinite(ts) || typeof display !== "string" || !display || display.indexOf("-----") !== -1) {
        invalid = true;
        return;
      }
      entries.push({
        key: key, name: DISPLAY_NAMES[key],
        type: PRAYER_KEYS.indexOf(key) !== -1 ? "prayer" : "marker",
        display: display, ts: ts, index: index
      });
    });
    if (invalid || entries.length !== ENTRY_KEYS.length) return { ok: false, error: "calculation" };

    // Strictly chronological by real instant; original key order is the stable tie-breaker.
    entries.sort(function (a, b) { return a.ts - b.ts || a.index - b.index; });

    var adj;
    try {
      adj = adjacentPrayers(settings, nowMs, today);
    } catch (err) {
      return { ok: false, error: "calculation" };
    }
    if (!adj.prev || !adj.next) return { ok: false, error: "calculation" };

    var prevDisplay, nextDisplay;
    try {
      prevDisplay = dayTimes(settings, adj.prev.date, settings.format)[adj.prev.key];
      nextDisplay = dayTimes(settings, adj.next.date, settings.format)[adj.next.key];
    } catch (err) {
      return { ok: false, error: "calculation" };
    }
    if (typeof prevDisplay !== "string" || prevDisplay.indexOf("-----") !== -1 ||
        typeof nextDisplay !== "string" || nextDisplay.indexOf("-----") !== -1) {
      return { ok: false, error: "calculation" };
    }

    var nextDate = calendarDate(adj.next.ts, settings.timezone, 0);
    var dayLabel = dateKey(nextDate) === dateKey(today) ? "today"
      : (dateKey(nextDate) === dateKey(shiftDate(today, 1)) ? "tomorrow" : "later");
    var span = adj.next.ts - adj.prev.ts;
    var progress = span > 0 ? Math.min(1, Math.max(0, (nowMs - adj.prev.ts) / span)) : 0;

    return {
      ok: true,
      now: nowMs,
      today: today,
      todayKey: dateKey(today),
      entries: entries,
      prev: {
        key: adj.prev.key, name: DISPLAY_NAMES[adj.prev.key], ts: adj.prev.ts,
        date: adj.prev.date, display: prevDisplay
      },
      next: {
        key: adj.next.key, name: DISPLAY_NAMES[adj.next.key], ts: adj.next.ts,
        date: nextDate, display: nextDisplay, dayLabel: dayLabel,
        id: adj.next.key + ":" + adj.next.ts
      },
      interval: { progress: progress, spanMs: span },
      countdownMs: Math.max(0, adj.next.ts - nowMs)
    };
  }

  function splitDuration(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return { hours: h, minutes: m, seconds: s, hh: String(h).padStart(2, "0"), mm: pad2(m), ss: pad2(s) };
  }

  function spokenDuration(ms) {
    var d = splitDuration(ms);
    var h = d.hours ? d.hours + (d.hours === 1 ? " hour" : " hours") + " " : "";
    var m = d.minutes ? d.minutes + (d.minutes === 1 ? " minute" : " minutes") + " " : "";
    var s = d.seconds + (d.seconds === 1 ? " second" : " seconds");
    return (h + m + s).trim();
  }

  function formatCoords(latitude, longitude) {
    var lat = Math.abs(latitude).toFixed(2) + "°" + (latitude >= 0 ? "N" : "S");
    var lon = Math.abs(longitude).toFixed(2) + "°" + (longitude >= 0 ? "E" : "W");
    return lat + " " + lon;
  }

  function formatCoordinateInput(value) {
    return String(Number(Number(value).toFixed(6)));
  }

  function locationLabel(settings) {
    var label = cleanLabel(settings.label);
    return label || formatCoords(settings.latitude, settings.longitude);
  }

  function partsMap(nowMs, timezone, options) {
    var parts = new Intl.DateTimeFormat("en-GB", Object.assign({ timeZone: timezone }, options)).formatToParts(new Date(nowMs));
    var map = {};
    parts.forEach(function (p) { if (p.type !== "literal") map[p.type] = p.value; });
    return map;
  }

  function formatContextDate(nowMs, timezone) {
    try {
      var p = partsMap(nowMs, timezone, { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
      return (p.weekday + " · " + p.day + " " + p.month + " " + p.year).toUpperCase();
    } catch (err) {
      return "";
    }
  }

  function formatLongDate(nowMs, timezone) {
    try {
      var p = partsMap(nowMs, timezone, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      return p.weekday + ", " + p.day + " " + p.month + " " + p.year;
    } catch (err) {
      return "";
    }
  }

  function formatTimezoneTime(nowMs, timezone) {
    try {
      var p = partsMap(nowMs, timezone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
      return p.hour + ":" + p.minute;
    } catch (err) {
      return "";
    }
  }

  function formatTimezoneOffset(nowMs, timezone) {
    try {
      var parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" }).formatToParts(new Date(nowMs));
      var name = "";
      parts.forEach(function (p) { if (p.type === "timeZoneName") name = p.value; });
      if (!name || name === "GMT") return "UTC+00:00";
      var m = name.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
      if (!m) return name.replace("GMT", "UTC");
      return "UTC" + m[1] + pad2(Number(m[2])) + ":" + (m[3] || "00");
    } catch (err) {
      return "";
    }
  }

  function offsetValue(nowMs, timezone) {
    var label = formatTimezoneOffset(nowMs, timezone);
    var m = label.match(/UTC([+-])(\d{2}):(\d{2})/);
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  }

  function timezoneOptions(current, device, nowMs) {
    var list;
    try {
      list = (typeof Intl.supportedValuesOf === "function") ? Intl.supportedValuesOf("timeZone").slice() : FALLBACK_TIMEZONES.slice();
    } catch (err) {
      list = FALLBACK_TIMEZONES.slice();
    }
    [current, device, "UTC", ...FALLBACK_TIMEZONES].forEach(function (tz) {
      if (tz && isValidTimezone(tz) && list.indexOf(tz) === -1) list.push(tz);
    });
    list.sort(function (a, b) {
      if (a === "UTC") return 1;
      if (b === "UTC") return -1;
      return a.localeCompare(b);
    });
    return list.map(function (tz) {
      return { value: tz, label: tz + " (UTC" + formatTimezoneOffset(nowMs, tz).replace("UTC", "") + ")" };
    });
  }

  return {
    ENTRY_KEYS: ENTRY_KEYS,
    PRAYER_KEYS: PRAYER_KEYS,
    DISPLAY_NAMES: DISPLAY_NAMES,
    METHODS: METHODS,
    METHOD_INFO: METHOD_INFO,
    FORMATS: FORMATS,
    THEMES: THEMES,
    FALLBACK_SETTINGS: FALLBACK_SETTINGS,
    calendarDate: calendarDate,
    dateKey: dateKey,
    shiftDate: shiftDate,
    isValidTimezone: isValidTimezone,
    createCalculator: createCalculator,
    dayTimes: dayTimes,
    coerceCoordinate: coerceCoordinate,
    cleanLabel: cleanLabel,
    validateSettings: validateSettings,
    mergeStoredSettings: mergeStoredSettings,
    adjacentPrayers: adjacentPrayers,
    buildView: buildView,
    splitDuration: splitDuration,
    spokenDuration: spokenDuration,
    formatCoords: formatCoords,
    formatCoordinateInput: formatCoordinateInput,
    locationLabel: locationLabel,
    formatContextDate: formatContextDate,
    formatLongDate: formatLongDate,
    formatTimezoneTime: formatTimezoneTime,
    formatTimezoneOffset: formatTimezoneOffset,
    offsetValue: offsetValue,
    timezoneOptions: timezoneOptions
  };
});
