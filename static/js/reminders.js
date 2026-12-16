import { getTodayIsoDate } from "./state.js";

const REMINDERS_STORAGE_KEY = "fazztracker_reminders_v1";
const FIRED_LOG_STORAGE_KEY = "fazztracker_reminders_fired_v1";

const DEFAULT_REMINDERS_CONFIG = {
  enabled: false,
  routines: {
    morning: { enabled: true, time: "07:30" },
    afternoon: { enabled: true, time: "13:00" },
    evening: { enabled: true, time: "20:30" },
  },
};

const ROUTINE_LABELS = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
};

let schedulerIntervalId = null;
let initialCheckTimerId = null;
let remainingResolverFn = null;

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_REMINDERS_CONFIG));
}

function isValidTimeString(rawTime) {
  return typeof rawTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime);
}

function readFiredMap() {
  try {
    const raw = window.localStorage.getItem(FIRED_LOG_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeFiredMap(firedMap) {
  try {
    window.localStorage.setItem(FIRED_LOG_STORAGE_KEY, JSON.stringify(firedMap));
  } catch {
    // Ignore storage write errors in restricted browsing modes.
  }
}

function getCurrentLocalHHMM() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export const dailyReminders = {
  isSupported() {
    return typeof window !== "undefined" && "Notification" in window;
  },

  getPermission() {
    if (!this.isSupported()) {
      return "unsupported";
    }
    return Notification.permission;
  },

  getSettings() {
    const base = cloneDefaults();
    try {
      const raw = window.localStorage.getItem(REMINDERS_STORAGE_KEY);
      if (!raw) {
        return base;
      }
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        base.enabled = Boolean(parsed.enabled);
        for (const key of ["morning", "afternoon", "evening"]) {
          const item = parsed.routines?.[key];
          if (item && typeof item === "object") {
            base.routines[key].enabled = Boolean(item.enabled);
            if (isValidTimeString(item.time)) {
              base.routines[key].time = item.time;
            }
          }
        }
      }
    } catch {
      return base;
    }
    return base;
  },

  saveSettings(nextSettings) {
    const current = this.getSettings();
    const merged = {
      enabled:
        typeof nextSettings?.enabled === "boolean"
          ? nextSettings.enabled
          : current.enabled,
      routines: {
        morning: { ...current.routines.morning },
        afternoon: { ...current.routines.afternoon },
        evening: { ...current.routines.evening },
      },
    };

    if (nextSettings?.routines && typeof nextSettings.routines === "object") {
      for (const key of ["morning", "afternoon", "evening"]) {
        const patch = nextSettings.routines[key];
        if (!patch || typeof patch !== "object") {
          continue;
        }
        if (typeof patch.enabled === "boolean") {
          merged.routines[key].enabled = patch.enabled;
        }
        if (isValidTimeString(patch.time)) {
          merged.routines[key].time = patch.time;
        }
      }
    }

    try {
      window.localStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage write errors.
    }
    return merged;
  },

  async requestPermission() {
    if (!this.isSupported()) {
      return "unsupported";
    }
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  },

  sendTestNotification() {
    if (!this.isSupported()) {
      return { ok: false, reason: "Browser notifications are not supported on this device." };
    }
    if (Notification.permission !== "granted") {
      return { ok: false, reason: "Enable browser notifications first to send a test reminder." };
    }
    try {
      new Notification("FazzTracker Reminder", {
        body: "Daily routine reminders are active on this browser.",
        icon: "/icons/icon-192.png",
        tag: "fazztracker-test-reminder",
      });
      return { ok: true, reason: "" };
    } catch {
      return { ok: false, reason: "Could not display browser notification." };
    }
  },

  checkDueReminders() {
    if (!this.isSupported() || Notification.permission !== "granted") {
      return;
    }
    const settings = this.getSettings();
    if (!settings.enabled) {
      return;
    }

    const todayIso = getTodayIsoDate();
    const nowHHMM = getCurrentLocalHHMM();
    const firedMap = readFiredMap();

    // Prune entries older than today to keep localStorage tiny.
    for (const key of Object.keys(firedMap)) {
      if (!key.startsWith(`${todayIso}:`)) {
        delete firedMap[key];
      }
    }

    const remainingByRoutine =
      typeof remainingResolverFn === "function" ? remainingResolverFn() : null;
    if (!remainingByRoutine) {
      return;
    }

    let didUpdateFired = false;
    for (const routineKey of ["morning", "afternoon", "evening"]) {
      const routineCfg = settings.routines[routineKey];
      if (!routineCfg?.enabled || !isValidTimeString(routineCfg.time)) {
        continue;
      }
      const firedKey = `${todayIso}:${routineKey}`;
      if (firedMap[firedKey]) {
        continue;
      }
      if (nowHHMM < routineCfg.time) {
        continue;
      }

      const remainingCount = Number(remainingByRoutine[routineKey] || 0);
      firedMap[firedKey] = true;
      didUpdateFired = true;

      if (remainingCount > 0) {
        const label = ROUTINE_LABELS[routineKey];
        try {
          new Notification(`${label} Routine \u2014 FazzTracker`, {
            body: `${remainingCount} habit${remainingCount === 1 ? "" : "s"} remaining in your ${label} routine.`,
            icon: "/icons/icon-192.png",
            tag: `fazztracker-routine-${routineKey}-${todayIso}`,
          });
        } catch {
          // Ignore notification constructor failures in restricted contexts.
        }
      }
    }

    if (didUpdateFired) {
      writeFiredMap(firedMap);
    }
  },

  startScheduler(getRemainingByRoutineFn) {
    remainingResolverFn = getRemainingByRoutineFn;
    this.stopScheduler();
    initialCheckTimerId = window.setTimeout(() => {
      this.checkDueReminders();
    }, 5000);
    schedulerIntervalId = window.setInterval(() => {
      this.checkDueReminders();
    }, 60000);
  },

  stopScheduler() {
    if (initialCheckTimerId !== null) {
      window.clearTimeout(initialCheckTimerId);
      initialCheckTimerId = null;
    }
    if (schedulerIntervalId !== null) {
      window.clearInterval(schedulerIntervalId);
      schedulerIntervalId = null;
    }
  },
};
