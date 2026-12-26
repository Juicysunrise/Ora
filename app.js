/*
 * Prayer Times — application controller.
 * Pure calculation lives in core.js; PrayTime remains untouched.
 * Classic script for file:// use with no build step.
 */
(function () {
  "use strict";

  var core = window.PrayerCore;
  if (!core) return;

  var STORAGE_KEY = "prayer-times.settings.v1";
  var SETTING_KEYS = ["method", "latitude", "longitude", "timezone", "format", "label", "theme"];

  function byId(id) { return document.getElementById(id); }

  var els = {
    html: document.documentElement,
    themeMeta: document.querySelector('meta[name="theme-color"]'),
    locationLabel: byId("location-label"),
    currentDate: byId("current-date"),
    storageBanner: byId("storage-banner"),
    loading: byId("loading-state"),
    errorState: byId("error-state"),
    errorOpenSettings: byId("error-open-settings"),
    dashboard: byId("dashboard"),
    nextName: byId("next-prayer-name"),
    liveDot: byId("live-dot"),
    cdHours: byId("cd-hours"),
    cdMinutes: byId("cd-minutes"),
    cdSeconds: byId("cd-seconds"),
    countdownA11y: byId("countdown-a11y"),
    targetDay: byId("target-day"),
    targetTime: byId("target-time"),
    rail: byId("interval-rail"),
    railPrev: byId("rail-prev"),
    railNext: byId("rail-next"),
    railFill: byId("rail-fill"),
    railThumb: byId("rail-thumb"),
    scheduleCaption: byId("schedule-caption"),
    scheduleBody: byId("schedule-body"),
    footer: byId("site-footer"),
    provenance: byId("provenance"),
    openSettings: byId("open-settings"),
    dialog: byId("settings-dialog"),
    form: byId("settings-form"),
    closeSettings: byId("close-settings"),
    storageNotice: byId("storage-notice"),
    formError: byId("form-error"),
    formErrorText: byId("form-error-text"),
    settingLabel: byId("setting-label"),
    settingLatitude: byId("setting-latitude"),
    settingLongitude: byId("setting-longitude"),
    locationError: byId("location-error"),
    locationErrorText: byId("location-error-text"),
    useLocation: byId("use-location"),
    geoButtonLabel: byId("geo-button-label"),
    geoNote: byId("geo-note"),
    settingTimezone: byId("setting-timezone"),
    timezonePreview: byId("timezone-preview"),
    settingMethod: byId("setting-method"),
    methodHelp: byId("method-help"),
    formatHelp: byId("format-help"),
    restoreDefaults: byId("restore-defaults"),
    applySettings: byId("apply-settings"),
    announcer: byId("announcer")
  };

  // The mutable radio groups are scoped to the form.
  function radioValue(name) {
    var checked = els.form.querySelector('input[name="' + name + '"]:checked');
    return checked ? checked.value : "";
  }

  // ---------------------------------------------------------------------------
  // Defaults, storage, and session state
  // ---------------------------------------------------------------------------

  var configDefaults = core.validateSettings(window.PRAY_CONFIG || core.FALLBACK_SETTINGS, core.FALLBACK_SETTINGS).settings;
  var storageAvailable = true;

  function readStoredSettings() {
    var raw;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      storageAvailable = false;
      return null;
    }
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  var stored = readStoredSettings();
  var merged = core.mergeStoredSettings(configDefaults, stored);
  var effective = merged.ok && merged.settings ? merged.settings : Object.assign({}, configDefaults);
  var preview = effective;

  var currentView = null;
  var renderedCalcKey = null;
  var renderedDayKey = null;
  var lastIntervalId = null;
  var lastProvenanceKey = "";
  var displayedState = null;
  var rowCache = {};
  var pulseTimer = 0;
  var announceTimer = 0;

  function sameSettings(a, b) {
    if (!a || !b) return false;
    for (var i = 0; i < SETTING_KEYS.length; i++) {
      if (a[SETTING_KEYS[i]] !== b[SETTING_KEYS[i]]) return false;
    }
    return true;
  }

  function calcKey(settings, dayKey) {
    return [
      settings.method, settings.latitude, settings.longitude,
      settings.timezone, settings.format, dayKey
    ].join("|");
  }

  function buildOverrides(settings) {
    var overrides = {};
    SETTING_KEYS.forEach(function (key) {
      if (settings[key] !== configDefaults[key]) overrides[key] = settings[key];
    });
    return overrides;
  }

  function persistSettings(settings) {
    var overrides = buildOverrides(settings);
    try {
      if (Object.keys(overrides).length === 0) window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
      storageAvailable = true;
    } catch (err) {
      storageAvailable = false;
    }
  }

  function syncStorageIndicators() {
    els.storageBanner.hidden = storageAvailable;
    els.storageNotice.hidden = storageAvailable;
  }

  // ---------------------------------------------------------------------------
  // Appearance
  // ---------------------------------------------------------------------------

  var darkMedia = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

  function resolvedTheme(theme) {
    if (theme === "dark") return "dark";
    if (theme === "light") return "light";
    return darkMedia && darkMedia.matches ? "dark" : "light";
  }

  function applyTheme(theme) {
    var mode = resolvedTheme(theme);
    els.html.dataset.theme = mode;
    if (els.themeMeta) els.themeMeta.setAttribute("content", mode === "dark" ? "#0B0B0C" : "#F4F2ED");
  }

  function onSystemThemeChange() {
    applyTheme(els.dialog.open ? (radioValue("theme") || "system") : effective.theme);
  }

  if (darkMedia) {
    if (typeof darkMedia.addEventListener === "function") darkMedia.addEventListener("change", onSystemThemeChange);
    else if (typeof darkMedia.addListener === "function") darkMedia.addListener(onSystemThemeChange);
  }

  // ---------------------------------------------------------------------------
  // Rendering: Today
  // ---------------------------------------------------------------------------

  function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }

  function pulseLiveDot() {
    els.liveDot.classList.remove("is-pulsing");
    void els.liveDot.offsetWidth;
    els.liveDot.classList.add("is-pulsing");
    window.clearTimeout(pulseTimer);
    pulseTimer = window.setTimeout(function () { els.liveDot.classList.remove("is-pulsing"); }, 650);
  }

  function announce(message) {
    window.clearTimeout(announceTimer);
    els.announcer.textContent = "";
    announceTimer = window.setTimeout(function () { els.announcer.textContent = message; }, 40);
  }

  function updateContext(settings, now) {
    var label = core.locationLabel(settings);
    setText(els.locationLabel, label);
    els.locationLabel.title = label;
    try {
      var dateText = core.formatContextDate(now, settings.timezone);
      setText(els.currentDate, dateText);
      els.currentDate.setAttribute("datetime", core.dateKey(core.calendarDate(now, settings.timezone, 0)));
    } catch (err) {
      setText(els.currentDate, "");
    }
  }

  function rebuildSchedule(view, settings) {
    var fragment = document.createDocumentFragment();
    rowCache = {};

    view.entries.forEach(function (entry) {
      var row = document.createElement("tr");
      row.className = "entry-row " + (entry.type === "prayer" ? "entry--prayer" : "entry--marker");

      var nameCell = document.createElement("td");
      nameCell.className = "entry-cell";
      var label = document.createElement("span");
      label.className = "entry-label";
      var dot = document.createElement("span");
      dot.className = "entry-dot";
      dot.setAttribute("aria-hidden", "true");
      var name = document.createElement("span");
      name.className = "entry-name";
      name.textContent = entry.name;
      label.appendChild(dot);
      label.appendChild(name);
      nameCell.appendChild(label);

      var timeCell = document.createElement("td");
      timeCell.className = "entry-time-cell";
      var time = document.createElement("time");
      time.className = "entry-time";
      time.textContent = entry.display;
      time.dateTime = new Date(entry.ts).toISOString();
      timeCell.appendChild(time);

      var statusCell = document.createElement("td");
      statusCell.className = "entry-status-cell";
      var tag = document.createElement("span");
      tag.className = "next-tag";
      tag.textContent = "Next";
      tag.hidden = true;
      statusCell.appendChild(tag);

      row.appendChild(nameCell);
      row.appendChild(timeCell);
      row.appendChild(statusCell);
      fragment.appendChild(row);
      rowCache[entry.key] = { row: row, tag: tag, entry: entry };
    });

    els.scheduleBody.replaceChildren(fragment);
    els.scheduleCaption.textContent = "Prayer schedule for " + core.formatLongDate(view.now, settings.timezone) + ".";
  }

  function updateScheduleState(view) {
    Object.keys(rowCache).forEach(function (key) {
      var item = rowCache[key];
      var isNext = item.entry.key === view.next.key && item.entry.ts === view.next.ts;
      var isPast = item.entry.ts <= view.now;
      item.row.classList.toggle("is-past", isPast && !isNext);
      item.row.classList.toggle("is-next", isNext);
      item.tag.hidden = !isNext;
      if (isNext) item.row.setAttribute("aria-current", "time");
      else item.row.removeAttribute("aria-current");
    });
  }

  function updateProvenance(settings, now) {
    var offset = core.formatTimezoneOffset(now, settings.timezone);
    var coords = core.formatCoords(settings.latitude, settings.longitude);
    var method = settings.method + " method";
    var timezone = settings.timezone + (offset ? " · " + offset : "");
    var key = method + "|" + coords + "|" + timezone;
    if (key === lastProvenanceKey) return;
    lastProvenanceKey = key;

    var items = [method, coords, timezone, "PrayTime 3.2"];
    var fragment = document.createDocumentFragment();
    items.forEach(function (text) {
      var li = document.createElement("li");
      li.textContent = text;
      fragment.appendChild(li);
    });
    els.provenance.replaceChildren(fragment);
  }

  function countdownPhrase(view, settings) {
    var when = "";
    if (view.next.dayLabel === "tomorrow") when = " tomorrow";
    else if (view.next.dayLabel === "later") {
      var date = core.formatLongDate(view.next.ts, settings.timezone);
      when = date ? " on " + date : "";
    }
    return view.next.name + when + " in " + core.spokenDuration(view.countdownMs);
  }

  function updateHero(view, settings) {
    setText(els.nextName, view.next.name);

    var dayWord = view.next.dayLabel === "tomorrow" ? "Tomorrow" : view.next.dayLabel === "later" ? "Later" : "Today";
    setText(els.targetDay, dayWord);
    setText(els.targetTime, view.next.display);
    els.targetTime.dateTime = new Date(view.next.ts).toISOString();

    var duration = core.splitDuration(view.countdownMs);
    setText(els.cdHours, duration.hh);
    setText(els.cdMinutes, duration.mm);
    setText(els.cdSeconds, duration.ss);
    setText(els.countdownA11y, countdownPhrase(view, settings) + ".");

    var title = "Prayer Times — " + view.next.name + " at " + view.next.display;
    if (document.title !== title) document.title = title;

    setText(els.railPrev, view.prev.name + " " + view.prev.display);
    setText(els.railNext, view.next.name + " " + view.next.display);
    var pct = Math.round(view.interval.progress * 100);
    els.rail.setAttribute("aria-valuenow", String(pct));
    els.rail.setAttribute("aria-valuetext",
      pct + "% of the interval from " + view.prev.name + " at " + view.prev.display +
      " to " + view.next.name + " at " + view.next.display +
      (view.next.dayLabel === "tomorrow" ? " tomorrow" : "") + ".");

    var position = (view.interval.progress * 100).toFixed(3) + "%";
    var intervalId = view.prev.key + ":" + view.prev.ts + "|" + view.next.key + ":" + view.next.ts;
    var reset = intervalId !== lastIntervalId;
    if (reset) els.rail.classList.add("is-resetting");
    els.railFill.style.width = position;
    els.railThumb.style.left = position;
    if (reset) {
      void els.rail.offsetWidth;
      els.rail.classList.remove("is-resetting");
      lastIntervalId = intervalId;
    }

    updateScheduleState(view);
  }

  function showErrorState() {
    var wasError = displayedState === "error";
    currentView = null;
    renderedCalcKey = null;
    renderedDayKey = null;
    lastIntervalId = null;
    els.loading.hidden = true;
    els.dashboard.hidden = true;
    els.footer.hidden = true;
    els.errorState.hidden = false;
    document.title = "Unable to calculate — Prayer Times";
    displayedState = "error";
    if (!wasError && !els.dialog.open) {
      announce("Unable to calculate prayer times. Check your location settings.");
    }
  }

  function renderNow(now, options) {
    options = options || {};
    var active = els.dialog.open ? preview : effective;

    updateContext(active, now);

    var view;
    try {
      view = core.buildView(active, now);
    } catch (err) {
      view = { ok: false, error: "calculation" };
    }

    if (!view || !view.ok) {
      showErrorState();
      return null;
    }

    currentView = view;
    displayedState = "ok";
    els.loading.hidden = true;
    els.errorState.hidden = true;
    els.dashboard.hidden = false;
    els.footer.hidden = false;

    var nextCalcKey = calcKey(active, view.todayKey);
    if (nextCalcKey !== renderedCalcKey) {
      rebuildSchedule(view, active);
      renderedCalcKey = nextCalcKey;
      renderedDayKey = view.todayKey;
    }
    renderedDayKey = view.todayKey;

    updateHero(view, active);
    updateProvenance(active, now);
    return view;
  }

  function tick() {
    var now = Date.now();
    if (!els.dialog.open) preview = effective;
    var previous = currentView ? { dayKey: renderedDayKey, nextId: currentView.next.id } : null;

    var view = renderNow(now, { source: "tick" });

    if (els.dialog.open) updateTimezonePreview(now);

    if (!els.dialog.open && view && previous) {
      if (previous.dayKey && view.todayKey !== previous.dayKey) {
        var dateText = core.formatLongDate(now, effective.timezone);
        announce((dateText ? dateText + ". " : "") + "Next prayer: " + view.next.name + " at " + view.next.display + ".");
        pulseLiveDot();
      } else if (view.next.id !== previous.nextId) {
        announce("Next prayer: " + view.next.name + " at " + view.next.display + ".");
        pulseLiveDot();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Settings form: options and helpers
  // ---------------------------------------------------------------------------

  function populateMethodOptions() {
    core.METHODS.forEach(function (method) {
      var option = document.createElement("option");
      option.value = method;
      var info = core.METHOD_INFO[method];
      option.textContent = info ? info.name + " (" + method + ")" : method;
      els.settingMethod.appendChild(option);
    });
  }

  function deviceTimezone() {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return core.isValidTimezone(tz) ? tz : "";
    } catch (err) {
      return "";
    }
  }

  function populateTimezoneOptions(current) {
    var options = core.timezoneOptions(current, deviceTimezone(), Date.now());
    var fragment = document.createDocumentFragment();
    options.forEach(function (item) {
      var option = document.createElement("option");
      option.value = item.value;
      option.textContent = item.label;
      fragment.appendChild(option);
    });
    els.settingTimezone.replaceChildren(fragment);
    els.settingTimezone.value = current;
  }

  function updateMethodHelp() {
    var method = els.settingMethod.value;
    var info = core.METHOD_INFO[method];
    els.methodHelp.textContent = info ? method + " — " + info.detail + "." : "";
  }

  function updateFormatHelp() {
    var format = radioValue("format");
    els.formatHelp.textContent = format === "12h"
      ? "Times show as 6:07 AM and 6:53 PM."
      : "Times show as 06:07 and 18:53.";
  }

  function updateTimezonePreview(now) {
    var tz = els.settingTimezone.value;
    if (!tz || !core.isValidTimezone(tz)) {
      els.timezonePreview.textContent = "";
      return;
    }
    var time = core.formatTimezoneTime(now, tz);
    var offset = core.formatTimezoneOffset(now, tz);
    els.timezonePreview.textContent = time && offset ? "Time there now: " + time + " · " + offset + "." : "";
  }

  function updateAuxiliary(now) {
    updateMethodHelp();
    updateFormatHelp();
    updateTimezonePreview(now);
  }

  function setInvalid(el, invalid) {
    if (invalid) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
  }

  function showErrors(errors) {
    errors = errors || {};

    var locationMessages = [];
    if (errors.latitude) locationMessages.push(errors.latitude);
    if (errors.longitude) locationMessages.push(errors.longitude);
    els.locationError.hidden = locationMessages.length === 0;
    els.locationErrorText.textContent = locationMessages.join(" ");
    setInvalid(els.settingLatitude, Boolean(errors.latitude));
    setInvalid(els.settingLongitude, Boolean(errors.longitude));

    var otherKeys = Object.keys(errors).filter(function (key) {
      return key !== "latitude" && key !== "longitude";
    });
    els.formError.hidden = otherKeys.length === 0;
    els.formErrorText.textContent = otherKeys.map(function (key) { return errors[key]; }).join(" ");

    setInvalid(els.settingMethod, Boolean(errors.method));
    setInvalid(els.settingTimezone, Boolean(errors.timezone));
    setInvalid(els.settingLabel, Boolean(errors.label));
  }

  function clearErrors() {
    showErrors({});
  }

  function focusFirstInvalid(errors) {
    if (errors.latitude) els.settingLatitude.focus();
    else if (errors.longitude) els.settingLongitude.focus();
    else if (errors.method) els.settingMethod.focus();
    else if (errors.timezone) els.settingTimezone.focus();
    else if (errors.label) els.settingLabel.focus();
  }

  function readFormCandidate() {
    return {
      method: els.settingMethod.value,
      latitude: els.settingLatitude.value,
      longitude: els.settingLongitude.value,
      timezone: els.settingTimezone.value,
      format: radioValue("format") || "24h",
      label: els.settingLabel.value,
      theme: radioValue("theme") || "system"
    };
  }

  function validateForm() {
    return core.validateSettings(readFormCandidate(), configDefaults);
  }

  function fillForm(settings) {
    els.settingLabel.value = settings.label;
    els.settingLatitude.value = core.formatCoordinateInput(settings.latitude);
    els.settingLongitude.value = core.formatCoordinateInput(settings.longitude);
    els.settingMethod.value = settings.method;
    populateTimezoneOptions(settings.timezone);
    var formatInput = els.form.querySelector('input[name="format"][value="' + settings.format + '"]');
    if (formatInput) formatInput.checked = true;
    var themeInput = els.form.querySelector('input[name="theme"][value="' + settings.theme + '"]');
    if (themeInput) themeInput.checked = true;
  }

  function updateApplyState(result) {
    var dirty = result.ok && !sameSettings(result.settings, effective);
    els.applySettings.disabled = !dirty;
  }

  // ---------------------------------------------------------------------------
  // Geolocation (opt-in, coordinates only; no reverse geocoding)
  // ---------------------------------------------------------------------------

  var geoBlocked = false;
  var geoLocating = false;
  var geoToken = 0;
  var dialogInvoker = null;

  function geoSupport() {
    if (!navigator.geolocation) {
      return { ok: false, message: "Location access isn't supported in this browser. Enter coordinates manually." };
    }
    if (!window.isSecureContext) {
      return { ok: false, message: "Location access needs a secure connection (HTTPS). Enter coordinates manually." };
    }
    return { ok: true, message: "" };
  }

  function setGeoNote(message, tone) {
    els.geoNote.textContent = message;
    if (tone) els.geoNote.setAttribute("data-tone", tone);
    else els.geoNote.removeAttribute("data-tone");
    els.geoNote.hidden = false;
  }

  function hideGeoNote() {
    if (geoBlocked) return;
    els.geoNote.hidden = true;
    els.geoNote.textContent = "";
    els.geoNote.removeAttribute("data-tone");
  }

  function configureGeoButton() {
    var support = geoSupport();
    geoBlocked = !support.ok;
    geoLocating = false;
    els.useLocation.disabled = geoBlocked;
    els.geoButtonLabel.textContent = "Use current location";
    if (geoBlocked) {
      setGeoNote(support.message, "muted");
      els.useLocation.setAttribute("aria-describedby", "geo-note");
    } else {
      els.geoNote.hidden = true;
      els.geoNote.textContent = "";
      els.geoNote.removeAttribute("data-tone");
      els.useLocation.removeAttribute("aria-describedby");
    }
  }

  function cancelGeoRequestSilently() {
    geoToken++;
    geoLocating = false;
    els.useLocation.disabled = geoBlocked;
    els.geoButtonLabel.textContent = "Use current location";
  }

  function cancelPendingGeo() {
    if (!geoLocating) return;
    cancelGeoRequestSilently();
    hideGeoNote();
  }

  function applyGeolocationResult(latitude, longitude) {
    els.settingLatitude.value = core.formatCoordinateInput(latitude);
    els.settingLongitude.value = core.formatCoordinateInput(longitude);
    els.settingLabel.value = "";
    setGeoNote("Coordinates updated from your browser. Check the timezone, then add a label if you like.", "ok");
    els.useLocation.focus();
    updateAuxiliary(Date.now());
    var result = validateForm();
    showErrors(result.errors);
    updateApplyState(result);
    applyTheme(radioValue("theme") || "system");
    if (result.ok) {
      preview = result.settings;
      renderNow(Date.now(), { source: "preview" });
    }
  }

  function requestLocation() {
    if (geoLocating) return;
    var support = geoSupport();
    if (!support.ok) {
      configureGeoButton();
      return;
    }

    var token = ++geoToken;
    var settled = false;
    geoLocating = true;
    els.useLocation.disabled = true;
    els.geoButtonLabel.textContent = "Locating…";
    setGeoNote("Requesting your location…", "muted");

    function onSuccess(position) {
      if (settled) return;
      settled = true;
      if (token !== geoToken || !els.dialog.open) return;
      geoLocating = false;
      els.useLocation.disabled = false;
      els.geoButtonLabel.textContent = "Use current location";
      var lat = Number(position.coords.latitude.toFixed(5));
      var lon = Number(position.coords.longitude.toFixed(5));
      applyGeolocationResult(lat, lon);
    }

    function onError(error) {
      if (settled) return;
      settled = true;
      if (token !== geoToken || !els.dialog.open) return;
      geoLocating = false;
      els.useLocation.disabled = false;
      els.geoButtonLabel.textContent = "Use current location";
      var message;
      if (error && error.code === 1) message = "Location permission was denied. Enter coordinates manually, or allow access in your browser settings.";
      else if (error && error.code === 3) message = "Locating took too long. Try again or enter coordinates manually.";
      else message = "Your location couldn't be determined. Enter coordinates manually.";
      setGeoNote(message, "error");
      els.useLocation.focus();
    }

    try {
      navigator.geolocation.getCurrentPosition(onSuccess, onError, {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 300000
      });
    } catch (err) {
      onError({ code: 2 });
    }
  }

  // ---------------------------------------------------------------------------
  // Settings form: editing, open, apply, cancel
  // ---------------------------------------------------------------------------

  function handleFormEdit(event) {
    var target = event ? event.target : null;
    if (target && (target === els.settingLatitude || target === els.settingLongitude || target === els.settingLabel)) {
      cancelPendingGeo();
      hideGeoNote();
    }

    var now = Date.now();
    updateAuxiliary(now);
    var result = validateForm();
    showErrors(result.errors);
    updateApplyState(result);
    applyTheme(radioValue("theme") || "system");

    if (result.ok) {
      preview = result.settings;
      renderNow(now, { source: "preview" });
    }
  }

  function openSettingsDialog(invoker) {
    if (els.dialog.open) return;

    dialogInvoker = invoker || els.openSettings;
    preview = effective;
    clearErrors();
    geoBlocked = false;
    geoLocating = false;
    geoToken++;

    syncStorageIndicators();
    fillForm(effective);
    updateAuxiliary(Date.now());
    configureGeoButton();
    els.applySettings.disabled = true;
    applyTheme(effective.theme);

    if (typeof els.dialog.showModal === "function") els.dialog.showModal();
    else els.dialog.setAttribute("open", "");

    els.html.classList.add("dialog-open");
    els.closeSettings.focus();
  }

  function cancelSettings() {
    if (!els.dialog.open) return;
    cancelGeoRequestSilently();
    hideGeoNote();
    preview = effective;
    applyTheme(effective.theme);
    clearErrors();
    els.dialog.close();
    renderNow(Date.now(), { source: "cancel" });
  }

  function applySettings(settings) {
    cancelGeoRequestSilently();
    effective = Object.assign({}, settings);
    preview = effective;
    persistSettings(effective);
    applyTheme(effective.theme);
    clearErrors();
    els.dialog.close();
    syncStorageIndicators();
    renderNow(Date.now(), { source: "apply" });
    if (currentView) {
      announce(storageAvailable
        ? "Settings saved."
        : "Settings applied for this session only. Browser storage is unavailable.");
    } else {
      announce((storageAvailable ? "Settings saved." : "Settings applied for this session only.") +
        " Prayer times could not be calculated for this location.");
    }
  }

  function dialogFocusable() {
    var nodes = els.form.querySelectorAll("button, input, select, textarea, a[href]");
    var list = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.disabled || el.type === "hidden" || el.tabIndex < 0 ||
          el.closest("[hidden]") || !el.getClientRects().length) continue;
      list.push(el);
    }
    return list;
  }

  function onFormSubmit(event) {
    event.preventDefault();
    var result = validateForm();
    showErrors(result.errors);
    updateApplyState(result);
    if (!result.ok) {
      updateAuxiliary(Date.now());
      focusFirstInvalid(result.errors);
      return;
    }
    if (!sameSettings(result.settings, effective)) applySettings(result.settings);
  }

  function restoreDefaults() {
    cancelGeoRequestSilently();
    hideGeoNote();
    fillForm(configDefaults);
    handleFormEdit();
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  els.form.addEventListener("input", function (event) {
    var target = event.target;
    if (target.tagName === "SELECT" || target.type === "radio") return;
    handleFormEdit(event);
  });

  els.form.addEventListener("change", function (event) {
    var target = event.target;
    if (target.tagName !== "SELECT" && target.type !== "radio") return;
    handleFormEdit(event);
  });

  els.form.addEventListener("keydown", function (event) {
    // Native modal dialogs already make the page inert; wrap at the ends so
    // Tab/Shift+Tab never pause on <body> between the last and first control.
    if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    var list = dialogFocusable();
    if (list.length === 0) return;
    var first = list[0];
    var last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  els.form.addEventListener("submit", onFormSubmit);
  els.closeSettings.addEventListener("click", cancelSettings);
  els.restoreDefaults.addEventListener("click", restoreDefaults);
  els.useLocation.addEventListener("click", requestLocation);

  els.openSettings.addEventListener("click", function () { openSettingsDialog(els.openSettings); });
  els.errorOpenSettings.addEventListener("click", function () { openSettingsDialog(els.errorOpenSettings); });

  els.dialog.addEventListener("cancel", function (event) {
    event.preventDefault();
    cancelSettings();
  });

  var pointerDownOnBackdrop = false;
  els.dialog.addEventListener("pointerdown", function (event) {
    pointerDownOnBackdrop = event.target === els.dialog;
  });
  els.dialog.addEventListener("click", function (event) {
    if (event.target === els.dialog && pointerDownOnBackdrop) cancelSettings();
    pointerDownOnBackdrop = false;
  });

  els.dialog.addEventListener("close", function () {
    els.html.classList.remove("dialog-open");
    cancelGeoRequestSilently();
    hideGeoNote();
    clearErrors();
    var invoker = dialogInvoker;
    dialogInvoker = null;
    if (preview !== effective) {
      preview = effective;
      applyTheme(effective.theme);
      renderNow(Date.now(), { source: "close" });
    }
    // Explicit restoration so focus never falls back to <body> after Apply or Escape.
    if (invoker === els.errorOpenSettings && !els.errorState.hidden) els.errorOpenSettings.focus();
    else if (invoker === els.errorOpenSettings) els.openSettings.focus();
    else if (invoker && !invoker.disabled) invoker.focus();
    else els.openSettings.focus();
  });

  // Prevent the browser from restoring stale form state on reload.
  els.form.setAttribute("autocomplete", "off");

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  populateMethodOptions();
  applyTheme(effective.theme);
  syncStorageIndicators();
  renderNow(Date.now(), { source: "boot" });
  window.setInterval(tick, 1000);
})();
