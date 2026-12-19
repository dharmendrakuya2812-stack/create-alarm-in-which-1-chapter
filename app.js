(function () {
  "use strict";

  const CHAPTERS = window.GITA_CHAPTERS || [];
  const TOTAL_CHAPTERS = CHAPTERS.length; // 18
  const TOTAL_VERSES = CHAPTERS.reduce((sum, ch) => sum + ch.verses, 0);
  const STORAGE_KEY = "gita_daily_alarm_v1";

  // Date helpers (strictly local calendar dates to avoid UTC drift)
  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function toDateKey(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
  }

  function addDays(date, days) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + days);
    return copy;
  }

  function diffDays(later, earlier) {
    const a = Date.UTC(later.getFullYear(), later.getMonth(), later.getDate());
    const b = Date.UTC(earlier.getFullYear(), earlier.getMonth(), earlier.getDate());
    return Math.round((a - b) / 86400000);
  }

  function formatDisplayDate(date) {
    return date.toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function formatShortDate(date) {
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  }

  // State management
  function defaultState() {
    return {
      alarmEnabled: true,
      alarmTime: "06:00",
      startDate: toDateKey(new Date()),
      advanceMode: "calendar",
      alarmSound: "bell",
      autoLoop: true,
      notifyEnabled: false,
      completedDates: {}, // { "1": "2026-12-19", ... } for active cycle
      historyDates: [], // unique YYYY-MM-DD dates when a chapter was completed (for streak)
      cyclesCompleted: 0,
      lastCycleIndex: 0,
      lastFiredDate: "",
      snoozeUntil: null, // epoch ms
      theme: window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return { ...defaultState(), ...parsed };
    } catch {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  let state = loadState();
  let selectedChapterNum = null;
  let audioCtx = null;
  let ringIntervalId = null;
  let isRinging = false;
  let toastTimeoutId = null;
  let lastRenderedDate = toDateKey(new Date());

  // DOM references
  const els = {
    clockTime: document.getElementById("clockTime"),
    clockDate: document.getElementById("clockDate"),
    themeToggle: document.getElementById("themeToggle"),
    themeIcon: document.getElementById("themeIcon"),

    dayBadge: document.getElementById("dayBadge"),
    cycleBadge: document.getElementById("cycleBadge"),
    statusBadge: document.getElementById("statusBadge"),
    prevChapterBtn: document.getElementById("prevChapterBtn"),
    todayChapterBtn: document.getElementById("todayChapterBtn"),
    nextChapterBtn: document.getElementById("nextChapterBtn"),

    chapterSanskrit: document.getElementById("chapterSanskrit"),
    chapterTitle: document.getElementById("chapterTitle"),
    chapterTransliteration: document.getElementById("chapterTransliteration"),
    chapterTheme: document.getElementById("chapterTheme"),
    chapterVerses: document.getElementById("chapterVerses"),
    chapterMinutes: document.getElementById("chapterMinutes"),
    chapterDate: document.getElementById("chapterDate"),
    chapterSummary: document.getElementById("chapterSummary"),
    chapterReflection: document.getElementById("chapterReflection"),
    markCompleteBtn: document.getElementById("markCompleteBtn"),
    previewAlarmBtn: document.getElementById("previewAlarmBtn"),

    alarmEnabled: document.getElementById("alarmEnabled"),
    countdownLabel: document.getElementById("countdownLabel"),
    countdownValue: document.getElementById("countdownValue"),
    countdownNote: document.getElementById("countdownNote"),
    alarmTime: document.getElementById("alarmTime"),
    startDate: document.getElementById("startDate"),
    advanceMode: document.getElementById("advanceMode"),
    alarmSound: document.getElementById("alarmSound"),
    testSoundBtn: document.getElementById("testSoundBtn"),
    autoLoop: document.getElementById("autoLoop"),
    notifyEnabled: document.getElementById("notifyEnabled"),
    notifyStatus: document.getElementById("notifyStatus"),
    exportCycles: document.getElementById("exportCycles"),
    exportIcsBtn: document.getElementById("exportIcsBtn"),

    resetProgressBtn: document.getElementById("resetProgressBtn"),
    progressBarWrap: document.getElementById("progressBarWrap"),
    progressBarFill: document.getElementById("progressBarFill"),
    statCompleted: document.getElementById("statCompleted"),
    statVerses: document.getElementById("statVerses"),
    statStreak: document.getElementById("statStreak"),
    statCycles: document.getElementById("statCycles"),
    finishDateBadge: document.getElementById("finishDateBadge"),
    scheduleGrid: document.getElementById("scheduleGrid"),

    alarmModal: document.getElementById("alarmModal"),
    alarmModalKicker: document.getElementById("alarmModalKicker"),
    alarmModalTitle: document.getElementById("alarmModalTitle"),
    alarmModalSanskrit: document.getElementById("alarmModalSanskrit"),
    alarmModalSummary: document.getElementById("alarmModalSummary"),
    alarmModalMeta: document.getElementById("alarmModalMeta"),
    modalCompleteBtn: document.getElementById("modalCompleteBtn"),
    modalSnoozeBtn: document.getElementById("modalSnoozeBtn"),
    modalDismissBtn: document.getElementById("modalDismissBtn"),

    resetModal: document.getElementById("resetModal"),
    confirmResetBtn: document.getElementById("confirmResetBtn"),
    cancelResetBtn: document.getElementById("cancelResetBtn"),

    toast: document.getElementById("toast"),
  };

  // Schedule & chapter logic
  function getScheduleContext(now = new Date()) {
    const start = parseDateKey(state.startDate || toDateKey(now));
    const offset = diffDays(now, start);

    if (state.advanceMode === "manual") {
      let nextIncomplete = TOTAL_CHAPTERS;
      for (let i = 1; i <= TOTAL_CHAPTERS; i++) {
        if (!state.completedDates[String(i)]) {
          nextIncomplete = i;
          break;
        }
      }
      return {
        start,
        offset,
        cycleIndex: state.lastCycleIndex || 0,
        cycleNumber: (state.cyclesCompleted || 0) + 1,
        todayChapterNum: nextIncomplete,
        isBeforeStart: offset < 0,
        isFinished: false,
      };
    }

    if (offset < 0) {
      return {
        start,
        offset,
        cycleIndex: 0,
        cycleNumber: 1,
        todayChapterNum: 1,
        isBeforeStart: true,
        isFinished: false,
      };
    }

    if (!state.autoLoop && offset >= TOTAL_CHAPTERS) {
      return {
        start,
        offset,
        cycleIndex: 0,
        cycleNumber: 1,
        todayChapterNum: TOTAL_CHAPTERS,
        isBeforeStart: false,
        isFinished: true,
      };
    }

    const cycleIndex = Math.floor(offset / TOTAL_CHAPTERS);
    return {
      start,
      offset,
      cycleIndex,
      cycleNumber: cycleIndex + 1,
      todayChapterNum: (offset % TOTAL_CHAPTERS) + 1,
      isBeforeStart: false,
      isFinished: false,
    };
  }

  function syncCycleRollover(ctx) {
    if (state.advanceMode !== "calendar" || !state.autoLoop) return;
    if (ctx.cycleIndex > (state.lastCycleIndex || 0)) {
      const allDone = Object.keys(state.completedDates).length === TOTAL_CHAPTERS;
      if (allDone) {
        state.cyclesCompleted = (state.cyclesCompleted || 0) + 1;
      }
      state.completedDates = {};
      state.lastCycleIndex = ctx.cycleIndex;
      saveState();
    }
  }

  function getScheduledDateForChapter(chapterNum, ctx) {
    const cycleStart = addDays(ctx.start, ctx.cycleIndex * TOTAL_CHAPTERS);
    return addDays(cycleStart, chapterNum - 1);
  }

  function getChapter(num) {
    return CHAPTERS[num - 1] || CHAPTERS[0];
  }

  function calculateStreak() {
    const unique = new Set(state.historyDates || []);
    if (unique.size === 0) return 0;

    let streak = 0;
    const today = new Date();
    const todayKey = toDateKey(today);
    const yesterdayKey = toDateKey(addDays(today, -1));

    let cursor = unique.has(todayKey)
      ? new Date(today.getFullYear(), today.getMonth(), today.getDate())
      : unique.has(yesterdayKey)
        ? addDays(today, -1)
        : null;

    if (!cursor) return 0;

    while (unique.has(toDateKey(cursor))) {
      streak += 1;
      cursor = addDays(cursor, -1);
    }
    return streak;
  }

  // Toast feedback
  function showToast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(toastTimeoutId);
    toastTimeoutId = setTimeout(() => {
      els.toast.hidden = true;
    }, 3200);
  }

  // Theme
  function applyTheme() {
    const dark = state.theme === "dark";
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    els.themeIcon.textContent = dark ? "☀" : "☾";
    els.themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  }

  // Web Audio synthesized chimes (no external files required)
  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(ctx, freq, startOffset, duration, peakGain, type = "sine") {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  function playChime(kind) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    if (kind === "bowl") {
      playTone(ctx, 216, 0, 3.2, 0.22, "sine");
      playTone(ctx, 432, 0.02, 2.8, 0.1, "sine");
      playTone(ctx, 648, 0.04, 2.1, 0.05, "sine");
      return;
    }

    if (kind === "chime") {
      playTone(ctx, 523.25, 0, 1.3, 0.16, "triangle");
      playTone(ctx, 659.25, 0.24, 1.3, 0.14, "triangle");
      playTone(ctx, 783.99, 0.48, 1.7, 0.16, "triangle");
      return;
    }

    // Default: Temple Bell
    playTone(ctx, 293.66, 0, 2.8, 0.24, "sine");
    playTone(ctx, 587.33, 0, 2.2, 0.12, "sine");
    playTone(ctx, 880, 0, 1.6, 0.06, "sine");
    playTone(ctx, 1174.66, 0.01, 1.1, 0.04, "sine");
  }

  function startRingingSound() {
    stopRingingSound();
    playChime(state.alarmSound);
    ringIntervalId = setInterval(() => {
      playChime(state.alarmSound);
    }, 3600);
  }

  function stopRingingSound() {
    if (ringIntervalId) {
      clearInterval(ringIntervalId);
      ringIntervalId = null;
    }
  }

  // Notifications
  function updateNotificationStatus() {
    if (!("Notification" in window)) {
      els.notifyEnabled.disabled = true;
      els.notifyStatus.textContent = "Desktop notifications are not supported by this browser.";
      return;
    }
    const perm = Notification.permission;
    if (perm === "granted") {
      els.notifyStatus.textContent = state.notifyEnabled
        ? "Notifications enabled for daily alarms."
        : "Permission granted. Toggle on to receive desktop alerts.";
    } else if (perm === "denied") {
      els.notifyStatus.textContent = "Notifications are blocked in your browser settings.";
    } else {
      els.notifyStatus.textContent = "Enable to get a system alert when the daily alarm fires.";
    }
  }

  function sendNotification(chapter) {
    if (!state.notifyEnabled || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    try {
      new Notification(`Gita Daily Alarm — Chapter ${chapter.chapter}: ${chapter.transliteration}`, {
        body: `${chapter.englishTitle} (${chapter.verses} verses · ~${chapter.readingMinutes} min)`,
        tag: "gita-daily-alarm",
      });
    } catch {
      // Ignore environments where Notification constructor is restricted
    }
  }

  // Alarm modal
  function triggerAlarm(chapter, isPreview = false) {
    isRinging = true;
    els.alarmModalKicker.textContent = isPreview ? "Alarm Preview" : "Daily Gita Alarm";
    els.alarmModalTitle.textContent = `Chapter ${chapter.chapter}: ${chapter.englishTitle}`;
    els.alarmModalSanskrit.textContent = `${chapter.sanskrit} · ${chapter.transliteration}`;
    els.alarmModalSummary.textContent = chapter.summary;
    els.alarmModalMeta.textContent = `${chapter.verses} verses · ~${chapter.readingMinutes} min read`;
    els.alarmModal.dataset.chapter = String(chapter.chapter);
    els.alarmModal.hidden = false;
    startRingingSound();
    if (!isPreview) {
      sendNotification(chapter);
    }
  }

  function closeAlarmModal() {
    isRinging = false;
    stopRingingSound();
    els.alarmModal.hidden = true;
  }

  // Completion toggling
  function setChapterComplete(chapterNum, isDone) {
    const key = String(chapterNum);
    const todayKey = toDateKey(new Date());

    if (isDone) {
      state.completedDates[key] = todayKey;
      if (!state.historyDates.includes(todayKey)) {
        state.historyDates.push(todayKey);
      }
      if (Object.keys(state.completedDates).length === TOTAL_CHAPTERS) {
        state.cyclesCompleted = (state.cyclesCompleted || 0) + 1;
        showToast("🎉 Congratulations! All 18 chapters complete!");
        if (state.autoLoop && state.advanceMode === "manual") {
          state.completedDates = {};
        }
      } else {
        showToast(`Chapter ${chapterNum} marked complete.`);
      }
    } else {
      delete state.completedDates[key];
      showToast(`Chapter ${chapterNum} marked incomplete.`);
    }

    saveState();
    renderAll();
  }

  // Rendering
  function renderHero(ctx) {
    const displayNum = selectedChapterNum || ctx.todayChapterNum;
    const ch = getChapter(displayNum);
    const scheduled = getScheduledDateForChapter(displayNum, ctx);
    const isCompleted = Boolean(state.completedDates[String(displayNum)]);
    const isToday = displayNum === ctx.todayChapterNum;

    els.dayBadge.textContent = `Day ${ch.chapter} of ${TOTAL_CHAPTERS}`;
    els.cycleBadge.textContent = `Cycle ${ctx.cycleNumber}`;

    els.statusBadge.className = "pill";
    if (isCompleted) {
      els.statusBadge.classList.add("pill-success");
      els.statusBadge.textContent = "Completed";
    } else if (isToday && ctx.isBeforeStart) {
      els.statusBadge.textContent = `Starts ${formatShortDate(ctx.start)}`;
    } else if (isToday) {
      els.statusBadge.classList.add("pill-accent");
      els.statusBadge.textContent = "Today's chapter";
    } else {
      els.statusBadge.textContent = "Previewing";
    }

    els.chapterSanskrit.textContent = ch.sanskrit;
    els.chapterTitle.textContent = `Chapter ${ch.chapter}: ${ch.englishTitle}`;
    els.chapterTransliteration.textContent = ch.transliteration;
    els.chapterTheme.textContent = ch.theme;
    els.chapterVerses.textContent = `${ch.verses} verses`;
    els.chapterMinutes.textContent = `~${ch.readingMinutes} min`;
    els.chapterDate.textContent = formatDisplayDate(scheduled);
    els.chapterSummary.textContent = ch.summary;
    els.chapterReflection.textContent = ch.reflection;

    els.markCompleteBtn.textContent = isCompleted ? "✓ Completed (Undo)" : "Mark Chapter Complete";
    els.markCompleteBtn.className = isCompleted ? "btn btn-done" : "btn btn-primary";
    els.markCompleteBtn.dataset.chapter = String(ch.chapter);
  }

  function renderStats(ctx) {
    const completedKeys = Object.keys(state.completedDates);
    const completedCount = completedKeys.length;
    const versesRead = completedKeys.reduce((sum, key) => {
      const ch = CHAPTERS[Number(key) - 1];
      return sum + (ch ? ch.verses : 0);
    }, 0);

    const pct = Math.round((completedCount / TOTAL_CHAPTERS) * 100);
    els.progressBarFill.style.width = `${pct}%`;
    els.progressBarWrap.setAttribute("aria-valuenow", String(completedCount));

    els.statCompleted.textContent = `${completedCount} / ${TOTAL_CHAPTERS}`;
    els.statVerses.textContent = `${versesRead} / ${TOTAL_VERSES}`;
    const streak = calculateStreak();
    els.statStreak.textContent = `${streak} ${streak === 1 ? "day" : "days"}`;
    els.statCycles.textContent = String(state.cyclesCompleted || 0);

    const finishDate = getScheduledDateForChapter(TOTAL_CHAPTERS, ctx);
    els.finishDateBadge.textContent = `Cycle completes ${formatShortDate(finishDate)}`;
  }

  function renderSchedule(ctx) {
    const displayNum = selectedChapterNum || ctx.todayChapterNum;
    const frag = document.createDocumentFragment();

    CHAPTERS.forEach((ch) => {
      const scheduled = getScheduledDateForChapter(ch.chapter, ctx);
      const isCompleted = Boolean(state.completedDates[String(ch.chapter)]);
      const isToday = ch.chapter === ctx.todayChapterNum;
      const isSelected = ch.chapter === displayNum;

      const tile = document.createElement("div");
      tile.className = "chapter-tile";
      tile.setAttribute("role", "listitem");
      tile.setAttribute("tabindex", "0");
      if (isToday) tile.classList.add("is-active");
      if (isSelected) tile.classList.add("is-selected");
      if (isCompleted) tile.classList.add("is-completed");

      const top = document.createElement("div");
      top.className = "tile-top";

      const dayLabel = document.createElement("span");
      dayLabel.className = "tile-day";
      dayLabel.textContent = isToday
        ? `Day ${ch.chapter} · Today`
        : `Day ${ch.chapter} · ${formatShortDate(scheduled)}`;

      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "tile-check";
      check.checked = isCompleted;
      check.setAttribute("aria-label", `Mark Chapter ${ch.chapter} complete`);
      check.addEventListener("click", (e) => {
        e.stopPropagation();
        setChapterComplete(ch.chapter, check.checked);
      });

      top.append(dayLabel, check);

      const title = document.createElement("p");
      title.className = "tile-title";
      title.textContent = ch.englishTitle;

      const sanskrit = document.createElement("span");
      sanskrit.className = "tile-sanskrit";
      sanskrit.textContent = ch.transliteration;

      const meta = document.createElement("div");
      meta.className = "tile-meta";
      meta.innerHTML = `<span>${ch.verses} verses</span><span>~${ch.readingMinutes} min</span>`;

      tile.append(top, title, sanskrit, meta);

      const selectTile = () => {
        selectedChapterNum = ch.chapter;
        renderAll();
      };
      tile.addEventListener("click", selectTile);
      tile.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectTile();
        }
      });

      frag.appendChild(tile);
    });

    els.scheduleGrid.innerHTML = "";
    els.scheduleGrid.appendChild(frag);
  }

  function renderControls() {
    els.alarmEnabled.checked = state.alarmEnabled;
    els.alarmTime.value = state.alarmTime;
    els.startDate.value = state.startDate;
    els.advanceMode.value = state.advanceMode;
    els.alarmSound.value = state.alarmSound;
    els.autoLoop.checked = state.autoLoop;
    els.notifyEnabled.checked = state.notifyEnabled;
    updateNotificationStatus();
  }

  function renderAll() {
    const ctx = getScheduleContext(new Date());
    syncCycleRollover(ctx);
    renderHero(ctx);
    renderStats(ctx);
    renderSchedule(ctx);
  }

  // Live clock & alarm watcher
  function updateClockAndAlarm() {
    const now = new Date();
    const currentDateKey = toDateKey(now);
    if (currentDateKey !== lastRenderedDate) {
      lastRenderedDate = currentDateKey;
      selectedChapterNum = null;
      renderAll();
    }
    els.clockTime.textContent = now.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    els.clockDate.textContent = formatDisplayDate(now);

    const ctx = getScheduleContext(now);
    const [hh, mm] = (state.alarmTime || "06:00").split(":").map(Number);

    // Snooze check
    if (state.alarmEnabled && state.snoozeUntil) {
      const remainingMs = state.snoozeUntil - now.getTime();
      if (remainingMs <= 0 && !isRinging) {
        state.snoozeUntil = null;
        saveState();
        triggerAlarm(getChapter(ctx.todayChapterNum), false);
      } else if (remainingMs > 0) {
        const secs = Math.ceil(remainingMs / 1000);
        els.countdownLabel.textContent = "Snoozed alarm in";
        els.countdownValue.textContent = `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`;
        els.countdownNote.textContent = `Chapter ${ctx.todayChapterNum}: ${getChapter(ctx.todayChapterNum).transliteration}`;
        return;
      }
    }

    if (!state.alarmEnabled) {
      els.countdownLabel.textContent = "Daily alarm paused";
      els.countdownValue.textContent = "OFF";
      els.countdownNote.textContent = "Toggle the switch above to resume.";
      return;
    }

    const nextAlarm = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    const todayKey = toDateKey(now);
    let targetChapterNum = ctx.todayChapterNum;

    if (now >= nextAlarm) {
      // Check if we should fire right now (within the exact minute and not yet fired today)
      const isExactMinute = now.getHours() === hh && now.getMinutes() === mm;
      if (isExactMinute && state.lastFiredDate !== todayKey && !isRinging) {
        state.lastFiredDate = todayKey;
        saveState();
        triggerAlarm(getChapter(ctx.todayChapterNum), false);
      }
      nextAlarm.setDate(nextAlarm.getDate() + 1);
      const tomorrowCtx = getScheduleContext(nextAlarm);
      targetChapterNum = tomorrowCtx.todayChapterNum;
    }

    const diffSec = Math.max(0, Math.floor((nextAlarm - now) / 1000));
    const hours = Math.floor(diffSec / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;

    els.countdownLabel.textContent = `Next alarm at ${state.alarmTime}`;
    els.countdownValue.textContent = `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
    const nextCh = getChapter(targetChapterNum);
    els.countdownNote.textContent = `Chapter ${nextCh.chapter}: ${nextCh.transliteration} (~${nextCh.readingMinutes} min)`;
  }

  // RFC 5545 .ics calendar export
  function escapeIcsText(text) {
    return String(text)
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r?\n/g, "\\n");
  }

  function formatIcsLocal(date, hh, mm) {
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(hh)}${pad(mm)}00`;
  }

  function exportIcsCalendar() {
    const cycles = Math.max(1, Number(els.exportCycles.value) || 1);
    const [hh, mm] = (state.alarmTime || "06:00").split(":").map(Number);
    const start = parseDateKey(state.startDate || toDateKey(new Date()));
    const nowStamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Gita Daily Alarm//1 Chapter Per Day//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:Bhagavad Gita Daily Chapter Alarm",
    ];

    const totalDays = cycles * TOTAL_CHAPTERS;
    for (let i = 0; i < totalDays; i++) {
      const ch = CHAPTERS[i % TOTAL_CHAPTERS];
      const cycleNum = Math.floor(i / TOTAL_CHAPTERS) + 1;
      const eventDate = addDays(start, i);
      const endDateTime = new Date(
        eventDate.getFullYear(),
        eventDate.getMonth(),
        eventDate.getDate(),
        hh,
        mm + ch.readingMinutes,
        0
      );

      const summary = `Gita Day ${ch.chapter}: Ch. ${ch.chapter} — ${ch.transliteration}`;
      const description = [
        `Bhagavad Gita — Chapter ${ch.chapter} (Cycle ${cycleNum})`,
        `${ch.sanskrit} | ${ch.englishTitle}`,
        `${ch.verses} verses · Estimated reading time: ${ch.readingMinutes} min`,
        "",
        ch.summary,
        "",
        `Daily Reflection: ${ch.reflection}`,
      ].join("\n");

      lines.push(
        "BEGIN:VEVENT",
        `UID:gita-ch${ch.chapter}-c${cycleNum}-${toDateKey(eventDate)}@gita-daily-alarm`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART:${formatIcsLocal(eventDate, hh, mm)}`,
        `DTEND:${formatIcsLocal(endDateTime, endDateTime.getHours(), endDateTime.getMinutes())}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `DESCRIPTION:${escapeIcsText(description)}`,
        "BEGIN:VALARM",
        "TRIGGER:PT0M",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcsText(`Time for Gita Chapter ${ch.chapter}: ${ch.transliteration}`)}`,
        "END:VALARM",
        "END:VEVENT"
      );
    }

    lines.push("END:VCALENDAR");
    const blob = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gita-daily-alarm-${totalDays}days.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Downloaded ${totalDays}-day alarm calendar (.ics).`);
  }

  // Event bindings
  function bindEvents() {
    els.themeToggle.addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
      saveState();
    });

    els.prevChapterBtn.addEventListener("click", () => {
      const ctx = getScheduleContext();
      const curr = selectedChapterNum || ctx.todayChapterNum;
      selectedChapterNum = curr > 1 ? curr - 1 : TOTAL_CHAPTERS;
      renderAll();
    });

    els.nextChapterBtn.addEventListener("click", () => {
      const ctx = getScheduleContext();
      const curr = selectedChapterNum || ctx.todayChapterNum;
      selectedChapterNum = curr < TOTAL_CHAPTERS ? curr + 1 : 1;
      renderAll();
    });

    els.todayChapterBtn.addEventListener("click", () => {
      selectedChapterNum = null;
      renderAll();
    });

    els.markCompleteBtn.addEventListener("click", () => {
      const chNum = Number(els.markCompleteBtn.dataset.chapter);
      const alreadyDone = Boolean(state.completedDates[String(chNum)]);
      setChapterComplete(chNum, !alreadyDone);
    });

    els.previewAlarmBtn.addEventListener("click", () => {
      const ctx = getScheduleContext();
      const chNum = selectedChapterNum || ctx.todayChapterNum;
      triggerAlarm(getChapter(chNum), true);
    });

    els.alarmEnabled.addEventListener("change", () => {
      state.alarmEnabled = els.alarmEnabled.checked;
      if (!state.alarmEnabled) state.snoozeUntil = null;
      saveState();
      updateClockAndAlarm();
      showToast(state.alarmEnabled ? "Daily alarm enabled." : "Daily alarm paused.");
    });

    els.alarmTime.addEventListener("change", () => {
      if (!els.alarmTime.value) return;
      state.alarmTime = els.alarmTime.value;
      state.lastFiredDate = "";
      state.snoozeUntil = null;
      saveState();
      updateClockAndAlarm();
      showToast(`Alarm time updated to ${state.alarmTime}.`);
    });

    els.startDate.addEventListener("change", () => {
      if (!els.startDate.value) return;
      state.startDate = els.startDate.value;
      state.lastCycleIndex = getScheduleContext(new Date()).cycleIndex;
      selectedChapterNum = null;
      saveState();
      renderAll();
      updateClockAndAlarm();
      showToast("Cycle start date updated.");
    });

    els.advanceMode.addEventListener("change", () => {
      state.advanceMode = els.advanceMode.value;
      selectedChapterNum = null;
      saveState();
      renderAll();
      updateClockAndAlarm();
    });

    els.alarmSound.addEventListener("change", () => {
      state.alarmSound = els.alarmSound.value;
      saveState();
    });

    els.testSoundBtn.addEventListener("click", () => {
      playChime(state.alarmSound);
    });

    els.autoLoop.addEventListener("change", () => {
      state.autoLoop = els.autoLoop.checked;
      saveState();
      renderAll();
    });

    els.notifyEnabled.addEventListener("change", async () => {
      if (!("Notification" in window)) {
        els.notifyEnabled.checked = false;
        return;
      }
      if (els.notifyEnabled.checked && Notification.permission === "default") {
        const result = await Notification.requestPermission();
        if (result !== "granted") {
          els.notifyEnabled.checked = false;
        }
      } else if (els.notifyEnabled.checked && Notification.permission === "denied") {
        els.notifyEnabled.checked = false;
        showToast("Please allow notifications in your browser settings.");
      }
      state.notifyEnabled = els.notifyEnabled.checked;
      saveState();
      updateNotificationStatus();
    });

    els.exportIcsBtn.addEventListener("click", exportIcsCalendar);

    // Alarm modal actions
    els.modalCompleteBtn.addEventListener("click", () => {
      const chNum = Number(els.alarmModal.dataset.chapter);
      closeAlarmModal();
      setChapterComplete(chNum, true);
    });

    els.modalSnoozeBtn.addEventListener("click", () => {
      closeAlarmModal();
      state.snoozeUntil = Date.now() + 5 * 60 * 1000;
      saveState();
      updateClockAndAlarm();
      showToast("Alarm snoozed for 5 minutes.");
    });

    els.modalDismissBtn.addEventListener("click", () => {
      closeAlarmModal();
    });

    // Reset modal
    els.resetProgressBtn.addEventListener("click", () => {
      els.resetModal.hidden = false;
    });

    els.cancelResetBtn.addEventListener("click", () => {
      els.resetModal.hidden = true;
    });

    els.confirmResetBtn.addEventListener("click", () => {
      state.completedDates = {};
      state.startDate = toDateKey(new Date());
      state.lastCycleIndex = 0;
      state.lastFiredDate = "";
      state.snoozeUntil = null;
      selectedChapterNum = null;
      saveState();
      els.resetModal.hidden = true;
      renderControls();
      renderAll();
      updateClockAndAlarm();
      showToast("Cycle reset. Today is Day 1.");
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!els.alarmModal.hidden) closeAlarmModal();
        if (!els.resetModal.hidden) els.resetModal.hidden = true;
      }
    });
  }

  // Initialize
  applyTheme();
  renderControls();
  renderAll();
  bindEvents();
  updateClockAndAlarm();
  setInterval(updateClockAndAlarm, 1000);
})();
