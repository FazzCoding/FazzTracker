import {
  ROUTINE_ORDER_MAP,
  THEME_PRESETS,
  addDaysToIsoDate,
  formatLocalIsoDate,
  getTodayIsoDate,
  getWeekDatesForIso,
  parseLocalIsoDate,
} from "./state.js";

const DEFAULT_SCHEDULE_DAYS = [0, 1, 2, 3, 4, 5, 6];
const MONTHLY_SKIP_DATE_LIMIT = 2;
const ALLOWED_THEME_SET = new Set(THEME_PRESETS.map((preset) => preset.key));
const ALLOWED_ROUTINE_SET = new Set(Object.keys(ROUTINE_ORDER_MAP));
const FORMULA_TRIGGER_PREFIXES = ["=", "+", "-", "@"];
const UTF8_BOM = "\ufeff";
const SHORT_PY_WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const STARTER_PRESETS = {
  daily_essentials: {
    category: "Daily",
    habits: [
      "Membersihkan kamar",
      "Sarapan",
      "Olahraga",
      "Membuang sampah",
      "Belajar",
      "Berbagi kebaikan",
      "Ibadah",
      "Melakukan hobi",
    ],
  },
  student_focus: {
    category: "Focus",
    habits: [
      "Deep Work 2 Jam",
      "Review Materi Kuliah",
      "Latihan Coding",
      "Baca 10 Halaman",
      "Tidur Sebelum 23.00",
    ],
  },
  wellness: {
    category: "Wellness",
    habits: [
      "Minum 2L Air",
      "Olahraga 30 Menit",
      "Sarapan Sehat",
      "Jalan 5.000 Langkah",
      "Tanpa Layar Sebelum Tidur",
    ],
  },
};

// Stored strictly in volatile JS memory so page reloads and logouts always reset cleanly.
let initialSnapshot = null;
let sandboxStore = null;

function deepCloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeOptionalText(rawValue) {
  if (rawValue === null || rawValue === undefined) {
    return null;
  }
  const trimmed = String(rawValue).trim();
  return trimmed ? trimmed : null;
}

function normalizeRoutineGroup(rawGroup) {
  const cleaned = String(rawGroup || "anytime").trim().toLowerCase();
  return ALLOWED_ROUTINE_SET.has(cleaned) ? cleaned : "anytime";
}

function normalizeTargetValue(rawTarget) {
  if (rawTarget === undefined || rawTarget === null) {
    return 1;
  }
  const numeric = Number(rawTarget);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 999) {
    throw new Error("Target value must be an integer between 1 and 999.");
  }
  return numeric;
}

function validateOptionalRating(rawScore, fieldName) {
  if (rawScore === null || rawScore === undefined) {
    return null;
  }
  const numeric = Number(rawScore);
  if (typeof rawScore === "boolean" || !Number.isInteger(numeric) || numeric < 1 || numeric > 5) {
    throw new Error(`${fieldName} must be an integer between 1 and 5, or null.`);
  }
  return numeric;
}

function validateScheduleDays(rawDays) {
  if (!Array.isArray(rawDays) || rawDays.length === 0) {
    throw new Error("Select at least one scheduled weekday.");
  }
  const uniqueDays = new Set();
  for (const item of rawDays) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > 6) {
      throw new Error("Each weekday in schedule_days must be an integer between 0 (Mon) and 6 (Sun).");
    }
    uniqueDays.add(item);
  }
  return [...uniqueDays].sort((a, b) => a - b);
}

function isValidIanaTimezone(timezoneName) {
  if (!timezoneName || typeof timezoneName !== "string") {
    return false;
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezoneName.trim() });
    return true;
  } catch {
    return false;
  }
}

function formatDateInTimezone(dateInstance, timezoneName) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezoneName || "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(dateInstance);
    const yearVal = parts.find((part) => part.type === "year")?.value;
    const monthVal = parts.find((part) => part.type === "month")?.value;
    const dayVal = parts.find((part) => part.type === "day")?.value;
    if (yearVal && monthVal && dayVal) {
      return `${yearVal}-${monthVal}-${dayVal}`;
    }
  } catch {
    // Fall back to local date formatting below.
  }
  return formatLocalIsoDate(dateInstance);
}

function getSandboxTodayIso() {
  const tz = sandboxStore?.user?.timezone || "Asia/Jakarta";
  const cutoff = Math.max(0, Math.min(4, Number(sandboxStore?.user?.day_cutoff_hour || 0)));
  const now = new Date();
  let todayIso = formatDateInTimezone(now, tz);
  if (cutoff > 0) {
    try {
      const hourParts = new Intl.DateTimeFormat("en-GB", {
        timeZone: tz,
        hour: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now);
      const localHour = Number(hourParts.find((part) => part.type === "hour")?.value ?? 24);
      if (Number.isFinite(localHour) && localHour < cutoff) {
        todayIso = addDaysToIsoDate(todayIso, -1);
      }
    } catch {
      if (now.getHours() < cutoff) {
        todayIso = addDaysToIsoDate(todayIso, -1);
      }
    }
  }
  return todayIso;
}

function timestampToUserIsoDate(isoTimestamp, timezoneName) {
  if (!isoTimestamp) {
    return getTodayIsoDate();
  }
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return getTodayIsoDate();
  }
  return formatDateInTimezone(parsed, timezoneName);
}

function isoDateToPythonWeekday(isoDate) {
  const jsWeekday = parseLocalIsoDate(isoDate).getDay();
  return (jsWeekday + 6) % 7;
}

function getDaysInMonth(yearNumber, monthNumber) {
  return new Date(yearNumber, monthNumber, 0).getDate();
}

function calculatePercentage(completedCount, totalCount) {
  if (totalCount <= 0) {
    return 0;
  }
  return Math.round(Math.min(100, (completedCount / totalCount) * 100) * 10) / 10;
}

function getCompletionStatus(completedCount, totalCount) {
  if (totalCount <= 0 || completedCount <= 0) {
    return "none";
  }
  if (completedCount >= totalCount) {
    return "full";
  }
  return "partial";
}

function requireInitializedStore() {
  if (!sandboxStore) {
    throw new Error("Demo sandbox is not initialized.");
  }
  return sandboxStore;
}

function hydrateStoreFromSnapshot(snapshotPayload) {
  const cloned = deepCloneJson(snapshotPayload);
  const habits = Array.isArray(cloned.habits) ? cloned.habits : [];
  const logs = Array.isArray(cloned.logs) ? cloned.logs : [];
  const checkins = Array.isArray(cloned.checkins) ? cloned.checkins : [];

  const habitTargetMap = new Map();

  habits.forEach((habit, index) => {
    habit.routine_group = normalizeRoutineGroup(habit.routine_group);
    habit.sort_order = Number.isInteger(habit.sort_order) ? habit.sort_order : index;
    habit.target_value = Math.max(1, Number(habit.target_value) || 1);
    habit.target_unit = normalizeOptionalText(habit.target_unit);
    habit.schedule_days =
      Array.isArray(habit.schedule_days) && habit.schedule_days.length > 0
        ? [...new Set(habit.schedule_days)].sort((a, b) => a - b)
        : [...DEFAULT_SCHEDULE_DAYS];
    habit.is_archived = Boolean(habit.is_archived || !habit.is_active);
    habit.is_active = !habit.is_archived;
    habitTargetMap.set(habit.id, habit.target_value);
  });

  for (const logEntry of logs) {
    const targetVal = habitTargetMap.get(logEntry.habit_id) || 1;
    logEntry.is_skipped = Boolean(logEntry.is_skipped);
    if (logEntry.is_skipped) {
      logEntry.completed = false;
      logEntry.progress_value = 0;
    } else {
      logEntry.completed = Boolean(logEntry.completed);
      const rawProg = Number(logEntry.progress_value) || 0;
      logEntry.progress_value =
        rawProg > 0 ? rawProg : logEntry.completed ? targetVal : 0;
    }
  }

  const maxHabitId = habits.reduce((acc, item) => Math.max(acc, Number(item.id) || 0), 100);
  const maxLogId = logs.reduce((acc, item) => Math.max(acc, Number(item.id) || 0), 1000);

  return {
    user: {
      ...cloned.user,
      is_admin: false,
      is_demo: true,
    },
    habits,
    logs,
    checkins,
    nextHabitId: maxHabitId + 1,
    nextLogId: maxLogId + 1,
  };
}

function getOrderedHabits(store) {
  return [...store.habits].sort((left, right) => {
    const leftGroupOrder = ROUTINE_ORDER_MAP[normalizeRoutineGroup(left.routine_group)] ?? 3;
    const rightGroupOrder = ROUTINE_ORDER_MAP[normalizeRoutineGroup(right.routine_group)] ?? 3;
    if (leftGroupOrder !== rightGroupOrder) {
      return leftGroupOrder - rightGroupOrder;
    }
    const leftSort = Number(left.sort_order) || 0;
    const rightSort = Number(right.sort_order) || 0;
    if (leftSort !== rightSort) {
      return leftSort - rightSort;
    }
    return left.id - right.id;
  });
}

function getNextSortOrder(store) {
  if (store.habits.length === 0) {
    return 0;
  }
  return (
    store.habits.reduce(
      (maxVal, item) => Math.max(maxVal, Number(item.sort_order) || 0),
      0
    ) + 1
  );
}

function getSkippedDatesInMonthSet(store, yearNumber, monthNumber) {
  const monthPrefix = `${yearNumber}-${String(monthNumber).padStart(2, "0")}-`;
  const skippedDates = new Set();
  for (const logEntry of store.logs) {
    if (logEntry.is_skipped && String(logEntry.log_date).startsWith(monthPrefix)) {
      skippedDates.add(logEntry.log_date);
    }
  }
  return skippedDates;
}

function buildHabitRules(store) {
  const orderedHabits = getOrderedHabits(store);
  const earliestActivityByHabit = new Map();

  for (const logEntry of store.logs) {
    const hasActivity =
      Boolean(logEntry.completed) ||
      Boolean(logEntry.is_skipped) ||
      (Number(logEntry.progress_value) || 0) > 0;
    if (!hasActivity) {
      continue;
    }
    const existingMin = earliestActivityByHabit.get(logEntry.habit_id);
    if (!existingMin || logEntry.log_date < existingMin) {
      earliestActivityByHabit.set(logEntry.habit_id, logEntry.log_date);
    }
  }

  const rules = [];
  const ruleById = new Map();

  for (const habit of orderedHabits) {
    const createdLocalDate = timestampToUserIsoDate(habit.created_at, store.user.timezone);
    const earliestLogged = earliestActivityByHabit.get(habit.id);
    const effectiveStartDate =
      earliestLogged && earliestLogged < createdLocalDate
        ? earliestLogged
        : createdLocalDate;
    const isArchived = Boolean(habit.is_archived || !habit.is_active);

    const rule = {
      habitId: habit.id,
      scheduleSet: new Set(
        Array.isArray(habit.schedule_days) && habit.schedule_days.length > 0
          ? habit.schedule_days
          : DEFAULT_SCHEDULE_DAYS
      ),
      effectiveStartDate,
      isArchived,
      archivedAt: habit.archived_at || null,
    };
    rules.push(rule);
    ruleById.set(habit.id, rule);
  }

  return { orderedHabits, rules, ruleById };
}

function isHabitActiveOnDate(rule, targetDateIso) {
  if (targetDateIso < rule.effectiveStartDate) {
    return false;
  }
  if (rule.isArchived) {
    if (!rule.archivedAt || targetDateIso >= rule.archivedAt) {
      return false;
    }
  }
  return true;
}

function isHabitDueOnDate(rule, targetDateIso) {
  return (
    isHabitActiveOnDate(rule, targetDateIso) &&
    rule.scheduleSet.has(isoDateToPythonWeekday(targetDateIso))
  );
}

function getDueHabitIdsForDate(rules, targetDateIso) {
  const dueSet = new Set();
  for (const rule of rules) {
    if (isHabitDueOnDate(rule, targetDateIso)) {
      dueSet.add(rule.habitId);
    }
  }
  return dueSet;
}

function calculateScheduledDailyTally(rules, targetDateIso, completedIdsOnDay, referenceTodayIso) {
  const dueHabitIds = getDueHabitIdsForDate(rules, targetDateIso);
  let dueCompletedCount = 0;
  let extraCompletedCount = 0;

  if (targetDateIso >= referenceTodayIso) {
    const unarchivedIds = new Set(
      rules.filter((rule) => !rule.isArchived).map((rule) => rule.habitId)
    );
    for (const habitId of completedIdsOnDay) {
      if (!unarchivedIds.has(habitId)) {
        continue;
      }
      if (dueHabitIds.has(habitId)) {
        dueCompletedCount += 1;
      } else {
        extraCompletedCount += 1;
      }
    }
  } else {
    for (const habitId of completedIdsOnDay) {
      if (dueHabitIds.has(habitId)) {
        dueCompletedCount += 1;
      } else {
        extraCompletedCount += 1;
      }
    }
  }

  const completedCount = dueCompletedCount + extraCompletedCount;
  const totalCount = dueHabitIds.size + extraCompletedCount;
  const percent = calculatePercentage(completedCount, totalCount);
  const status = getCompletionStatus(completedCount, totalCount);

  return { completedCount, totalCount, percent, status };
}

function buildCompletedByDateMap(store, startDateIso = null, endDateIso = null) {
  const completedByDate = new Map();
  for (const logEntry of store.logs) {
    if (!logEntry.completed || logEntry.is_skipped) {
      continue;
    }
    if (startDateIso && logEntry.log_date < startDateIso) {
      continue;
    }
    if (endDateIso && logEntry.log_date > endDateIso) {
      continue;
    }
    if (!completedByDate.has(logEntry.log_date)) {
      completedByDate.set(logEntry.log_date, new Set());
    }
    completedByDate.get(logEntry.log_date).add(logEntry.habit_id);
  }
  return completedByDate;
}

function buildSkippedByDateMap(store) {
  const skippedByDate = new Map();
  for (const logEntry of store.logs) {
    if (!logEntry.is_skipped) {
      continue;
    }
    if (!skippedByDate.has(logEntry.log_date)) {
      skippedByDate.set(logEntry.log_date, new Set());
    }
    skippedByDate.get(logEntry.log_date).add(logEntry.habit_id);
  }
  return skippedByDate;
}

function calculateMonthlySummary(yearNumber, monthNumber, rules, completedByDate, referenceTodayIso) {
  const daysInMonth = getDaysInMonth(yearNumber, monthNumber);
  const monthPadded = String(monthNumber).padStart(2, "0");
  let monthlyCompleted = 0;
  let monthlyTotal = 0;
  const perDayMap = {};

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
    const dateKey = `${yearNumber}-${monthPadded}-${String(dayNum).padStart(2, "0")}`;
    const completedIds = completedByDate.get(dateKey) || new Set();
    const { completedCount, totalCount, percent, status } = calculateScheduledDailyTally(
      rules,
      dateKey,
      completedIds,
      referenceTodayIso
    );
    monthlyCompleted += completedCount;
    monthlyTotal += totalCount;
    perDayMap[dateKey] = {
      date: dateKey,
      completed: completedCount,
      total: totalCount,
      percent,
      status,
    };
  }

  const monthlyPercent = calculatePercentage(monthlyCompleted, monthlyTotal);
  return { monthlyPercent, monthlyCompleted, monthlyTotal, perDayMap };
}

function calculateStreaks(rules, completedByDate, skippedByDate, referenceDateIso) {
  const nonEmptyPastOrTodayDates = [];
  for (const [logDay, completedSet] of completedByDate.entries()) {
    if (completedSet.size > 0 && logDay <= referenceDateIso) {
      nonEmptyPastOrTodayDates.push(logDay);
    }
  }
  if (nonEmptyPastOrTodayDates.length === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  nonEmptyPastOrTodayDates.sort();
  let earliestDate = nonEmptyPastOrTodayDates[0];
  for (const rule of rules) {
    if (rule.effectiveStartDate <= referenceDateIso && rule.effectiveStartDate < earliestDate) {
      earliestDate = rule.effectiveStartDate;
    }
  }

  const unarchivedIds = new Set(
    rules.filter((rule) => !rule.isArchived).map((rule) => rule.habitId)
  );

  let runningStreak = 0;
  let longestStreak = 0;
  let currentStreak = 0;
  let cursorDate = earliestDate;

  while (cursorDate <= referenceDateIso) {
    const dueIds = getDueHabitIdsForDate(rules, cursorDate);
    const rawCompleted = completedByDate.get(cursorDate) || new Set();
    const rawSkipped = skippedByDate.get(cursorDate) || new Set();

    const effectiveCompleted =
      cursorDate >= referenceDateIso
        ? new Set([...rawCompleted].filter((id) => unarchivedIds.has(id)))
        : rawCompleted;
    const effectiveSkipped =
      cursorDate >= referenceDateIso
        ? new Set([...rawSkipped].filter((id) => unarchivedIds.has(id)))
        : rawSkipped;

    if (dueIds.size > 0) {
      const hasAnyDueCompleted = [...dueIds].some((id) => effectiveCompleted.has(id));
      if (hasAnyDueCompleted) {
        runningStreak += 1;
        if (runningStreak > longestStreak) {
          longestStreak = runningStreak;
        }
      } else if (effectiveSkipped.size > 0) {
        // Excused skip preserves streak without incrementing it.
      } else if (cursorDate < referenceDateIso) {
        runningStreak = 0;
      }
    } else if (effectiveCompleted.size > 0 && cursorDate < referenceDateIso) {
      runningStreak += 1;
      if (runningStreak > longestStreak) {
        longestStreak = runningStreak;
      }
    }

    if (cursorDate === referenceDateIso) {
      currentStreak = runningStreak;
    }
    cursorDate = addDaysToIsoDate(cursorDate, 1);
  }

  return { currentStreak, longestStreak };
}

function calculateHabitStreaks(rule, completedDatesSet, skippedDatesSet, referenceDateIso) {
  const pastOrTodayCompleted = [...completedDatesSet].filter(
    (dateIso) => dateIso <= referenceDateIso
  );
  if (pastOrTodayCompleted.length === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }
  pastOrTodayCompleted.sort();
  const earliestDate =
    rule.effectiveStartDate < pastOrTodayCompleted[0]
      ? rule.effectiveStartDate
      : pastOrTodayCompleted[0];

  let runningStreak = 0;
  let longestStreak = 0;
  let currentStreak = 0;
  let cursorDate = earliestDate;

  while (cursorDate <= referenceDateIso) {
    const isDue = isHabitDueOnDate(rule, cursorDate);
    const hideArchived = cursorDate >= referenceDateIso && rule.isArchived;
    const isDone = !hideArchived && completedDatesSet.has(cursorDate);
    const isSkip = !hideArchived && skippedDatesSet.has(cursorDate);

    if (isDue) {
      if (isDone) {
        runningStreak += 1;
        if (runningStreak > longestStreak) {
          longestStreak = runningStreak;
        }
      } else if (isSkip) {
        // Excused skip freezes streak without incrementing.
      } else if (cursorDate < referenceDateIso) {
        runningStreak = 0;
      }
    } else if (isDone && cursorDate < referenceDateIso) {
      runningStreak += 1;
      if (runningStreak > longestStreak) {
        longestStreak = runningStreak;
      }
    }

    if (cursorDate === referenceDateIso) {
      currentStreak = runningStreak;
    }
    cursorDate = addDaysToIsoDate(cursorDate, 1);
  }

  return { currentStreak, longestStreak };
}

function calculateHabitHeatmap84d(rule, logByDateMap, targetValue, referenceTodayIso) {
  const todayPyWeekday = isoDateToPythonWeekday(referenceTodayIso);
  const daysUntilSunday = 6 - todayPyWeekday;
  const gridEnd = addDaysToIsoDate(referenceTodayIso, daysUntilSunday);
  const gridStart = addDaysToIsoDate(gridEnd, -83);

  const cells = [];
  let cursorDate = gridStart;
  while (cursorDate <= gridEnd) {
    let status = "rest";
    let progressVal = 0;

    if (cursorDate > referenceTodayIso) {
      status = "future";
      progressVal = 0;
    } else {
      const logEntry = logByDateMap.get(cursorDate);
      const isSkipped = logEntry ? Boolean(logEntry.is_skipped) : false;
      const isCompleted = !isSkipped && Boolean(logEntry?.completed);
      const rawProg = logEntry ? Number(logEntry.progress_value) || 0 : 0;
      progressVal = isSkipped
        ? 0
        : rawProg > 0
        ? rawProg
        : isCompleted
        ? targetValue
        : 0;

      if (isCompleted) {
        status = "done";
      } else if (isSkipped) {
        status = "skipped";
      } else if (targetValue > 1 && progressVal > 0) {
        status = "partial";
      } else if (isHabitDueOnDate(rule, cursorDate)) {
        status = "missed";
      } else {
        status = "rest";
      }
    }

    cells.push({
      date: cursorDate,
      status,
      progress_value: progressVal,
    });
    cursorDate = addDaysToIsoDate(cursorDate, 1);
  }

  return cells;
}

function resolveNextSandboxLogState(habit, existingLog, payload) {
  const targetVal = Math.max(1, Number(habit.target_value) || 1);
  const prevCompleted = existingLog ? Boolean(existingLog.completed) : false;
  const prevSkipped = existingLog ? Boolean(existingLog.is_skipped) : false;
  let prevProgress = 0;
  if (existingLog && !prevSkipped) {
    const rawProg = Number(existingLog.progress_value) || 0;
    prevProgress = rawProg > 0 ? rawProg : prevCompleted ? targetVal : 0;
  }

  const hasExplicitSkip = "is_skipped" in payload && payload.is_skipped !== undefined && payload.is_skipped !== null;
  const hasExplicitProgress = "progress_value" in payload && payload.progress_value !== undefined && payload.progress_value !== null;
  const hasExplicitCompleted = "completed" in payload && payload.completed !== undefined && payload.completed !== null;

  let nextSkipped = prevSkipped;
  if (hasExplicitSkip) {
    nextSkipped = Boolean(payload.is_skipped);
  } else if (
    (hasExplicitCompleted && Boolean(payload.completed)) ||
    (hasExplicitProgress && Number(payload.progress_value) > 0)
  ) {
    nextSkipped = false;
  }

  if (nextSkipped) {
    return { nextCompleted: false, nextProgress: 0, nextSkipped: true };
  }

  let nextCompleted = false;
  let nextProgress = 0;

  if (targetVal > 1) {
    if (hasExplicitProgress) {
      nextProgress = Math.max(0, Math.round(Number(payload.progress_value) || 0));
      nextCompleted = nextProgress >= targetVal;
    } else if (hasExplicitCompleted) {
      if (payload.completed) {
        nextProgress = Math.max(prevProgress, targetVal);
        nextCompleted = true;
      } else {
        nextProgress = 0;
        nextCompleted = false;
      }
    } else if (prevSkipped && hasExplicitSkip) {
      nextProgress = 0;
      nextCompleted = false;
    } else {
      nextProgress = prevProgress;
      nextCompleted = nextProgress >= targetVal;
    }
  } else {
    if (hasExplicitCompleted) {
      nextCompleted = Boolean(payload.completed);
      nextProgress = nextCompleted ? 1 : 0;
    } else if (hasExplicitProgress) {
      nextProgress = Number(payload.progress_value) >= 1 ? 1 : 0;
      nextCompleted = nextProgress >= 1;
    } else if (prevSkipped && hasExplicitSkip) {
      nextCompleted = false;
      nextProgress = 0;
    } else {
      nextCompleted = prevCompleted;
      nextProgress = nextCompleted ? 1 : 0;
    }
  }

  return { nextCompleted, nextProgress, nextSkipped: false };
}

function sanitizeCsvField(rawValue, shouldNeutralizeFormula = false) {
  if (rawValue === null || rawValue === undefined) {
    return "";
  }
  let textValue = String(rawValue);
  if (
    shouldNeutralizeFormula &&
    FORMULA_TRIGGER_PREFIXES.some((prefix) => textValue.startsWith(prefix))
  ) {
    textValue = `'${textValue}`;
  }
  if (/[",\r\n]/.test(textValue)) {
    return `"${textValue.replace(/"/g, '""')}"`;
  }
  return textValue;
}

function buildExportFilename(startDate, endDate) {
  let rangeSlug = "all-time";
  if (startDate && endDate) {
    rangeSlug = `${startDate}-to-${endDate}`;
  } else if (startDate) {
    rangeSlug = `from-${startDate}`;
  } else if (endDate) {
    rangeSlug = `until-${endDate}`;
  }
  return `fazztracker-${rangeSlug}.csv`;
}

export const demoSandbox = {
  isActive() {
    return sandboxStore !== null;
  },

  initializeFromSnapshot(snapshotPayload) {
    initialSnapshot = deepCloneJson(snapshotPayload);
    sandboxStore = hydrateStoreFromSnapshot(initialSnapshot);
    return deepCloneJson(sandboxStore.user);
  },

  resetToInitialSnapshot() {
    if (!initialSnapshot) {
      throw new Error("No initial demo snapshot available.");
    }
    sandboxStore = hydrateStoreFromSnapshot(initialSnapshot);
    return deepCloneJson(sandboxStore.user);
  },

  clear() {
    initialSnapshot = null;
    sandboxStore = null;
  },

  getSeedHabitDefinitions() {
    if (!sandboxStore) {
      return [];
    }
    return getOrderedHabits(sandboxStore)
      .filter((habit) => !habit.is_archived && habit.is_active)
      .slice(0, 30)
      .map((habit, index) => ({
        name: habit.name,
        category: habit.category || null,
        routine_group: normalizeRoutineGroup(habit.routine_group),
        schedule_days: [...habit.schedule_days],
        target_value: Math.max(1, Number(habit.target_value) || 1),
        target_unit: habit.target_unit || null,
        sort_order: Number.isInteger(habit.sort_order) ? habit.sort_order : index,
      }));
  },

  getMe() {
    const store = requireInitializedStore();
    return deepCloneJson(store.user);
  },

  updatePreferences(payload = {}) {
    const store = requireInitializedStore();
    if (payload.name !== undefined && payload.name !== null) {
      const cleanedName = String(payload.name).trim();
      if (!cleanedName) {
        throw new Error("Name cannot be blank.");
      }
      store.user.name = cleanedName;
    }
    if (payload.theme !== undefined && payload.theme !== null) {
      if (!ALLOWED_THEME_SET.has(payload.theme)) {
        throw new Error(`Invalid theme '${payload.theme}'.`);
      }
      store.user.theme = payload.theme;
    }
    if (payload.timezone !== undefined && payload.timezone !== null) {
      const cleanedTz = String(payload.timezone).trim();
      if (!isValidIanaTimezone(cleanedTz)) {
        throw new Error(`Invalid IANA timezone '${payload.timezone}'.`);
      }
      store.user.timezone = cleanedTz;
    }
    if (payload.day_cutoff_hour !== undefined && payload.day_cutoff_hour !== null) {
      const cutoffVal = Number(payload.day_cutoff_hour);
      if (!Number.isInteger(cutoffVal) || cutoffVal < 0 || cutoffVal > 4) {
        throw new Error("Day cutoff hour must be between 0 and 4.");
      }
      store.user.day_cutoff_hour = cutoffVal;
    }
    return deepCloneJson(store.user);
  },

  getHabits(shouldIncludeArchived = false) {
    const store = requireInitializedStore();
    const ordered = getOrderedHabits(store);
    const filtered = shouldIncludeArchived
      ? ordered
      : ordered.filter((habit) => !habit.is_archived && habit.is_active);
    return deepCloneJson(filtered);
  },

  createHabit(payload = {}) {
    const store = requireInitializedStore();
    const cleanedName = String(payload.name || "").trim();
    if (!cleanedName) {
      throw new Error("Habit name cannot be blank.");
    }
    const scheduleDays =
      payload.schedule_days !== undefined
        ? validateScheduleDays(payload.schedule_days)
        : [...DEFAULT_SCHEDULE_DAYS];
    const targetVal = normalizeTargetValue(payload.target_value);
    const routineGroup = normalizeRoutineGroup(payload.routine_group);
    const sortOrder = Number.isInteger(payload.sort_order)
      ? payload.sort_order
      : getNextSortOrder(store);

    const newHabit = {
      id: store.nextHabitId,
      user_id: store.user.id,
      name: cleanedName,
      category: normalizeOptionalText(payload.category),
      routine_group: routineGroup,
      sort_order: sortOrder,
      target_value: targetVal,
      target_unit: targetVal > 1 ? normalizeOptionalText(payload.target_unit) : normalizeOptionalText(payload.target_unit),
      schedule_days: scheduleDays,
      is_active: true,
      is_archived: false,
      archived_at: null,
      created_at: new Date().toISOString(),
    };
    store.nextHabitId += 1;
    store.habits.push(newHabit);
    return deepCloneJson(newHabit);
  },

  updateHabit(habitId, payload = {}) {
    const store = requireInitializedStore();
    const targetHabit = store.habits.find((item) => item.id === Number(habitId));
    if (!targetHabit) {
      throw new Error("Habit not found.");
    }

    if ("name" in payload && payload.name !== null && payload.name !== undefined) {
      const cleanedName = String(payload.name).trim();
      if (!cleanedName) {
        throw new Error("Habit name cannot be blank.");
      }
      targetHabit.name = cleanedName;
    }
    if ("category" in payload) {
      targetHabit.category = normalizeOptionalText(payload.category);
    }
    if ("routine_group" in payload && payload.routine_group !== null && payload.routine_group !== undefined) {
      targetHabit.routine_group = normalizeRoutineGroup(payload.routine_group);
    }
    if ("sort_order" in payload && Number.isInteger(payload.sort_order)) {
      targetHabit.sort_order = payload.sort_order;
    }
    if ("target_value" in payload && payload.target_value !== null && payload.target_value !== undefined) {
      targetHabit.target_value = normalizeTargetValue(payload.target_value);
      if (targetHabit.target_value === 1 && !("target_unit" in payload)) {
        targetHabit.target_unit = null;
      }
    }
    if ("target_unit" in payload) {
      targetHabit.target_unit = normalizeOptionalText(payload.target_unit);
    }
    if ("schedule_days" in payload && payload.schedule_days !== null && payload.schedule_days !== undefined) {
      targetHabit.schedule_days = validateScheduleDays(payload.schedule_days);
    }

    const todayIso = getSandboxTodayIso();
    if ("is_archived" in payload && typeof payload.is_archived === "boolean") {
      targetHabit.is_archived = payload.is_archived;
      targetHabit.is_active = !payload.is_archived;
      targetHabit.archived_at = payload.is_archived ? todayIso : null;
    } else if ("is_active" in payload && typeof payload.is_active === "boolean") {
      targetHabit.is_active = payload.is_active;
      targetHabit.is_archived = !payload.is_active;
      targetHabit.archived_at = payload.is_active ? null : todayIso;
    }

    return deepCloneJson(targetHabit);
  },

  reorderHabits(itemsPayload) {
    const store = requireInitializedStore();
    const items = Array.isArray(itemsPayload)
      ? itemsPayload
      : Array.isArray(itemsPayload?.items)
      ? itemsPayload.items
      : [];
    if (items.length === 0) {
      throw new Error("Reorder list cannot be empty.");
    }

    const habitById = new Map(store.habits.map((habit) => [habit.id, habit]));
    for (const entry of items) {
      const matched = habitById.get(Number(entry.id));
      if (!matched) {
        throw new Error(`Habit ${entry.id} not found.`);
      }
      matched.sort_order = Number(entry.sort_order) || 0;
    }

    return this.getHabits(false);
  },

  archiveHabit(habitId) {
    const store = requireInitializedStore();
    const targetHabit = store.habits.find((item) => item.id === Number(habitId));
    if (!targetHabit) {
      throw new Error("Habit not found.");
    }
    targetHabit.is_archived = true;
    targetHabit.is_active = false;
    targetHabit.archived_at = getSandboxTodayIso();
    return deepCloneJson(targetHabit);
  },

  unarchiveHabit(habitId) {
    const store = requireInitializedStore();
    const targetHabit = store.habits.find((item) => item.id === Number(habitId));
    if (!targetHabit) {
      throw new Error("Habit not found.");
    }
    targetHabit.is_archived = false;
    targetHabit.is_active = true;
    targetHabit.archived_at = null;
    return deepCloneJson(targetHabit);
  },

  deleteHabit(habitId) {
    const store = requireInitializedStore();
    const numericId = Number(habitId);
    const habitIndex = store.habits.findIndex((item) => item.id === numericId);
    if (habitIndex < 0) {
      throw new Error("Habit not found.");
    }
    const [deletedHabit] = store.habits.splice(habitIndex, 1);
    store.logs = store.logs.filter((logEntry) => logEntry.habit_id !== numericId);
    return deepCloneJson(deletedHabit);
  },

  applyPreset(presetKey) {
    const store = requireInitializedStore();
    const presetConfig = STARTER_PRESETS[presetKey];
    if (!presetConfig) {
      throw new Error(`Unknown preset '${presetKey}'.`);
    }

    const existingByNormalizedName = new Map();
    for (const habit of getOrderedHabits(store)) {
      const normalizedKey = habit.name.trim().toLowerCase();
      if (!existingByNormalizedName.has(normalizedKey) || !habit.is_archived) {
        existingByNormalizedName.set(normalizedKey, habit);
      }
    }

    let nextOrder = getNextSortOrder(store);
    const addedHabits = [];
    for (const habitName of presetConfig.habits) {
      const normalizedKey = habitName.trim().toLowerCase();
      const matchedHabit = existingByNormalizedName.get(normalizedKey);
      if (matchedHabit) {
        if (matchedHabit.is_archived || !matchedHabit.is_active) {
          matchedHabit.is_archived = false;
          matchedHabit.is_active = true;
          matchedHabit.archived_at = null;
          if (!matchedHabit.category) {
            matchedHabit.category = presetConfig.category;
          }
          addedHabits.push(matchedHabit);
        }
        continue;
      }

      const createdHabit = {
        id: store.nextHabitId,
        user_id: store.user.id,
        name: habitName,
        category: presetConfig.category,
        routine_group: "anytime",
        sort_order: nextOrder,
        target_value: 1,
        target_unit: null,
        schedule_days: [...DEFAULT_SCHEDULE_DAYS],
        is_active: true,
        is_archived: false,
        archived_at: null,
        created_at: new Date().toISOString(),
      };
      nextOrder += 1;
      store.nextHabitId += 1;
      store.habits.push(createdHabit);
      existingByNormalizedName.set(normalizedKey, createdHabit);
      addedHabits.push(createdHabit);
    }

    return {
      preset: presetKey,
      added_count: addedHabits.length,
      habits: deepCloneJson(addedHabits),
    };
  },

  getYearCalendar(year) {
    const store = requireInitializedStore();
    const yearNumber = Number(year);
    const todayIso = getSandboxTodayIso();
    const { orderedHabits, rules } = buildHabitRules(store);
    const activeHabitsCount = orderedHabits.filter(
      (habit) => !habit.is_archived && habit.is_active
    ).length;

    const completedByDate = buildCompletedByDateMap(
      store,
      `${yearNumber}-01-01`,
      `${yearNumber}-12-31`
    );

    let yearlyCompleted = 0;
    let yearlyTotal = 0;
    const monthPercentages = {};
    const months = [];
    const dayStatuses = {};

    for (let monthNum = 1; monthNum <= 12; monthNum += 1) {
      const { monthlyPercent, monthlyCompleted, monthlyTotal, perDayMap } =
        calculateMonthlySummary(yearNumber, monthNum, rules, completedByDate, todayIso);
      yearlyCompleted += monthlyCompleted;
      yearlyTotal += monthlyTotal;
      monthPercentages[monthNum] = monthlyPercent;
      months.push({
        month: monthNum,
        progress_percent: monthlyPercent,
        completed_count: monthlyCompleted,
        total_count: monthlyTotal,
      });
      for (const [dateKey, dayInfo] of Object.entries(perDayMap)) {
        dayStatuses[dateKey] = dayInfo.status;
      }
    }

    return {
      year: yearNumber,
      yearly_progress_percent: calculatePercentage(yearlyCompleted, yearlyTotal),
      active_habits_count: activeHabitsCount,
      month_percentages: monthPercentages,
      months,
      day_statuses: dayStatuses,
    };
  },

  getMonthCalendar(year, month) {
    const store = requireInitializedStore();
    const yearNumber = Number(year);
    const monthNumber = Number(month);
    const todayIso = getSandboxTodayIso();
    const { orderedHabits, rules } = buildHabitRules(store);
    const activeHabitsCount = orderedHabits.filter(
      (habit) => !habit.is_archived && habit.is_active
    ).length;

    const allCompletedByDate = buildCompletedByDateMap(store);
    const allSkippedByDate = buildSkippedByDateMap(store);
    const monthPadded = String(monthNumber).padStart(2, "0");
    const lastDay = getDaysInMonth(yearNumber, monthNumber);
    const monthStart = `${yearNumber}-${monthPadded}-01`;
    const monthEnd = `${yearNumber}-${monthPadded}-${String(lastDay).padStart(2, "0")}`;

    const monthCompletedByDate = new Map();
    for (const [dateKey, habitIdSet] of allCompletedByDate.entries()) {
      if (dateKey >= monthStart && dateKey <= monthEnd) {
        monthCompletedByDate.set(dateKey, habitIdSet);
      }
    }

    const { monthlyPercent, perDayMap } = calculateMonthlySummary(
      yearNumber,
      monthNumber,
      rules,
      monthCompletedByDate,
      todayIso
    );
    const { currentStreak, longestStreak } = calculateStreaks(
      rules,
      allCompletedByDate,
      allSkippedByDate,
      todayIso
    );
    const skipsUsedMonth = getSkippedDatesInMonthSet(store, yearNumber, monthNumber).size;

    return {
      year: yearNumber,
      month: monthNumber,
      monthly_progress_percent: monthlyPercent,
      current_streak: currentStreak,
      longest_streak: longestStreak,
      active_habits_count: activeHabitsCount,
      skips_used_month: skipsUsedMonth,
      skips_limit_month: MONTHLY_SKIP_DATE_LIMIT,
      days: perDayMap,
    };
  },

  getWeekCalendar(dateString) {
    const store = requireInitializedStore();
    const todayIso = getSandboxTodayIso();
    const weekDates = getWeekDatesForIso(dateString);
    const weekStart = weekDates[0];
    const weekEnd = weekDates[6];
    const parsedRef = parseLocalIsoDate(dateString);

    const { orderedHabits, ruleById } = buildHabitRules(store);
    const activeHabits = orderedHabits.filter(
      (habit) => !habit.is_archived && habit.is_active
    );

    const logLookup = new Map();
    for (const logEntry of store.logs) {
      if (logEntry.log_date >= weekStart && logEntry.log_date <= weekEnd) {
        logLookup.set(`${logEntry.habit_id}:${logEntry.log_date}`, logEntry);
      }
    }

    let totalDoneSlots = 0;
    let totalDueSlots = 0;
    const habitRows = [];

    for (const habit of activeHabits) {
      const rule = ruleById.get(habit.id);
      const targetVal = Math.max(1, Number(habit.target_value) || 1);
      const scheduledMask = weekDates.map((isoDate) =>
        rule.scheduleSet.has(isoDateToPythonWeekday(isoDate))
      );
      const dailyFlags = [];
      const dayProgressValues = [];
      const daySkippedFlags = [];

      for (const isoDate of weekDates) {
        const cellLog = logLookup.get(`${habit.id}:${isoDate}`);
        if (!cellLog) {
          dailyFlags.push(false);
          dayProgressValues.push(0);
          daySkippedFlags.push(false);
        } else {
          const isSkipped = Boolean(cellLog.is_skipped);
          const isCompleted = isSkipped ? false : Boolean(cellLog.completed);
          const rawProg = Number(cellLog.progress_value) || 0;
          const resolvedProg = isSkipped
            ? 0
            : rawProg > 0
            ? rawProg
            : isCompleted
            ? targetVal
            : 0;
          dailyFlags.push(isCompleted);
          dayProgressValues.push(resolvedProg);
          daySkippedFlags.push(isSkipped);
        }
      }

      let scheduledCount = 0;
      let completedDays = 0;
      let extraUnscheduledCompleted = 0;

      for (let idx = 0; idx < 7; idx += 1) {
        if (scheduledMask[idx]) {
          scheduledCount += 1;
          totalDueSlots += 1;
          if (dailyFlags[idx]) {
            completedDays += 1;
            totalDoneSlots += 1;
          }
        } else if (dailyFlags[idx]) {
          completedDays += 1;
          extraUnscheduledCompleted += 1;
          totalDueSlots += 1;
          totalDoneSlots += 1;
        }
      }

      const denominator = scheduledCount + extraUnscheduledCompleted;
      habitRows.push({
        habit_id: habit.id,
        name: habit.name,
        category: habit.category,
        routine_group: normalizeRoutineGroup(habit.routine_group),
        sort_order: Number(habit.sort_order) || 0,
        target_value: targetVal,
        target_unit: habit.target_unit || null,
        schedule_days: [...habit.schedule_days],
        scheduled_mask: scheduledMask,
        days: dailyFlags,
        day_progress_values: dayProgressValues,
        day_skipped_flags: daySkippedFlags,
        completed_days: completedDays,
        total_days: denominator,
        ratio: `${completedDays}/${denominator}`,
        percent: calculatePercentage(completedDays, denominator),
      });
    }

    const dailySummaries = weekDates.map((isoDate, dayIndex) => {
      let doneCount = 0;
      let dueCount = 0;
      for (const row of habitRows) {
        if (row.scheduled_mask[dayIndex]) {
          dueCount += 1;
          if (row.days[dayIndex]) {
            doneCount += 1;
          }
        } else if (row.days[dayIndex]) {
          dueCount += 1;
          doneCount += 1;
        }
      }
      return {
        date: isoDate,
        completed: doneCount,
        total: dueCount,
        percent: calculatePercentage(doneCount, dueCount),
        status: getCompletionStatus(doneCount, dueCount),
      };
    });

    const skipsUsedMonth = getSkippedDatesInMonthSet(
      store,
      parsedRef.getFullYear(),
      parsedRef.getMonth() + 1
    ).size;

    return {
      reference_date: dateString,
      today_date: todayIso,
      start_date: weekStart,
      end_date: weekEnd,
      week_dates: weekDates,
      weekly_progress_percent: calculatePercentage(totalDoneSlots, totalDueSlots),
      skips_used_month: skipsUsedMonth,
      skips_limit_month: MONTHLY_SKIP_DATE_LIMIT,
      daily_summaries: dailySummaries,
      habits: habitRows,
    };
  },

  getDayCalendar(dateString) {
    const store = requireInitializedStore();
    const todayIso = getSandboxTodayIso();
    const isToday = dateString === todayIso;
    const parsedTarget = parseLocalIsoDate(dateString);
    const { orderedHabits, rules, ruleById } = buildHabitRules(store);

    const logByHabitId = new Map();
    for (const logEntry of store.logs) {
      if (logEntry.log_date === dateString) {
        logByHabitId.set(logEntry.habit_id, logEntry);
      }
    }

    const checklistItems = [];
    for (const habit of orderedHabits) {
      const rule = ruleById.get(habit.id);
      const matchedLog = logByHabitId.get(habit.id);

      if (rule.isArchived) {
        if (dateString >= todayIso) {
          continue;
        }
        const wasActiveThen = isHabitActiveOnDate(rule, dateString);
        const hasHistoricalLog =
          Boolean(matchedLog) &&
          (Boolean(matchedLog.completed) ||
            Boolean(matchedLog.is_skipped) ||
            (Number(matchedLog.progress_value) || 0) > 0 ||
            Boolean(matchedLog.note) ||
            Boolean(matchedLog.doc_link));
        if (!wasActiveThen && !hasHistoricalLog) {
          continue;
        }
      }

      const isScheduledForDay =
        dateString >= todayIso
          ? rule.scheduleSet.has(isoDateToPythonWeekday(dateString))
          : isHabitDueOnDate(rule, dateString);

      const targetVal = Math.max(1, Number(habit.target_value) || 1);
      const isSkipped = matchedLog ? Boolean(matchedLog.is_skipped) : false;
      const isCompleted = isSkipped
        ? false
        : matchedLog
        ? Boolean(matchedLog.completed)
        : false;
      const rawProg = matchedLog ? Number(matchedLog.progress_value) || 0 : 0;
      const resolvedProg = isSkipped
        ? 0
        : rawProg > 0
        ? rawProg
        : isCompleted
        ? targetVal
        : 0;

      checklistItems.push({
        habit_id: habit.id,
        name: habit.name,
        category: habit.category,
        routine_group: normalizeRoutineGroup(habit.routine_group),
        sort_order: Number(habit.sort_order) || 0,
        target_value: targetVal,
        target_unit: habit.target_unit || null,
        schedule_days: [...habit.schedule_days],
        is_scheduled: isScheduledForDay,
        is_active: !rule.isArchived,
        is_archived: rule.isArchived,
        completed: isCompleted,
        progress_value: resolvedProg,
        is_skipped: isSkipped,
        doc_link: matchedLog ? matchedLog.doc_link : null,
        note: matchedLog ? matchedLog.note : null,
      });
    }

    const completedHabitIds = new Set();
    for (const logEntry of logByHabitId.values()) {
      if (logEntry.completed && !logEntry.is_skipped) {
        completedHabitIds.add(logEntry.habit_id);
      }
    }

    const { completedCount, totalCount, percent } = calculateScheduledDailyTally(
      rules,
      dateString,
      completedHabitIds,
      todayIso
    );

    const skipsUsedMonth = getSkippedDatesInMonthSet(
      store,
      parsedTarget.getFullYear(),
      parsedTarget.getMonth() + 1
    ).size;

    const matchedCheckin = store.checkins.find(
      (entry) => String(entry.checkin_date) === dateString
    );

    return {
      date: dateString,
      today_date: todayIso,
      is_today: isToday,
      is_locked: false,
      daily_progress_percent: percent,
      completed_count: completedCount,
      total_count: totalCount,
      skips_used_month: skipsUsedMonth,
      skips_limit_month: MONTHLY_SKIP_DATE_LIMIT,
      checkin: matchedCheckin ? deepCloneJson(matchedCheckin) : null,
      habits: checklistItems,
    };
  },

  getInsights(year = null, month = null) {
    const store = requireInitializedStore();
    const todayIso = getSandboxTodayIso();
    const parsedToday = parseLocalIsoDate(todayIso);
    const targetYear =
      year !== null && year !== undefined ? Number(year) : parsedToday.getFullYear();
    const targetMonth =
      month !== null && month !== undefined ? Number(month) : parsedToday.getMonth() + 1;

    const { orderedHabits, rules, ruleById } = buildHabitRules(store);
    const allCompletedByDate = buildCompletedByDateMap(store);
    const allSkippedByDate = buildSkippedByDateMap(store);

    const completedDatesByHabit = new Map();
    const skippedDatesByHabit = new Map();
    const logByHabitDate = new Map();
    let totalCompletedAllTime = 0;

    for (const logEntry of store.logs) {
      if (!logByHabitDate.has(logEntry.habit_id)) {
        logByHabitDate.set(logEntry.habit_id, new Map());
      }
      logByHabitDate.get(logEntry.habit_id).set(logEntry.log_date, logEntry);

      if (logEntry.completed && !logEntry.is_skipped) {
        totalCompletedAllTime += 1;
        if (!completedDatesByHabit.has(logEntry.habit_id)) {
          completedDatesByHabit.set(logEntry.habit_id, new Set());
        }
        completedDatesByHabit.get(logEntry.habit_id).add(logEntry.log_date);
      } else if (logEntry.is_skipped) {
        if (!skippedDatesByHabit.has(logEntry.habit_id)) {
          skippedDatesByHabit.set(logEntry.habit_id, new Set());
        }
        skippedDatesByHabit.get(logEntry.habit_id).add(logEntry.log_date);
      }
    }

    const monthPadded = String(targetMonth).padStart(2, "0");
    const lastDay = getDaysInMonth(targetYear, targetMonth);
    const monthStart = `${targetYear}-${monthPadded}-01`;
    const monthEnd = `${targetYear}-${monthPadded}-${String(lastDay).padStart(2, "0")}`;

    const monthCompletedByDate = new Map();
    for (const [dateKey, habitIds] of allCompletedByDate.entries()) {
      if (dateKey >= monthStart && dateKey <= monthEnd) {
        monthCompletedByDate.set(dateKey, habitIds);
      }
    }

    const { monthlyPercent, monthlyCompleted } = calculateMonthlySummary(
      targetYear,
      targetMonth,
      rules,
      monthCompletedByDate,
      todayIso
    );
    const { currentStreak, longestStreak } = calculateStreaks(
      rules,
      allCompletedByDate,
      allSkippedByDate,
      todayIso
    );

    const lookbackStart = addDaysToIsoDate(todayIso, -89);
    const completedPerWd = [0, 0, 0, 0, 0, 0, 0];
    const duePerWd = [0, 0, 0, 0, 0, 0, 0];
    let wdCursor = lookbackStart;
    while (wdCursor <= todayIso) {
      const completedIds = allCompletedByDate.get(wdCursor) || new Set();
      const { completedCount, totalCount } = calculateScheduledDailyTally(
        rules,
        wdCursor,
        completedIds,
        todayIso
      );
      const pyWd = isoDateToPythonWeekday(wdCursor);
      completedPerWd[pyWd] += completedCount;
      duePerWd[pyWd] += totalCount;
      wdCursor = addDaysToIsoDate(wdCursor, 1);
    }

    let bestIndex = null;
    let bestRate = -1;
    let bestCompleted = -1;
    const weekdayProductivity = SHORT_PY_WEEKDAY_LABELS.map((label, wd) => {
      const rate = calculatePercentage(completedPerWd[wd], duePerWd[wd]);
      if (duePerWd[wd] > 0 && completedPerWd[wd] > 0) {
        if (rate > bestRate || (rate === bestRate && completedPerWd[wd] > bestCompleted)) {
          bestRate = rate;
          bestCompleted = completedPerWd[wd];
          bestIndex = wd;
        }
      }
      return {
        weekday: wd,
        label,
        completed: completedPerWd[wd],
        due: duePerWd[wd],
        completion_rate: rate,
        is_best: false,
      };
    });

    let bestWeekday = null;
    if (bestIndex !== null) {
      weekdayProductivity[bestIndex].is_best = true;
      bestWeekday = SHORT_PY_WEEKDAY_LABELS[bestIndex];
    }

    const moodScores = [];
    const energyScores = [];
    for (const checkinEntry of store.checkins) {
      const cDate = String(checkinEntry.checkin_date || "");
      if (cDate >= monthStart && cDate <= monthEnd) {
        if (checkinEntry.mood !== null && checkinEntry.mood !== undefined) {
          moodScores.push(Number(checkinEntry.mood));
        }
        if (checkinEntry.energy !== null && checkinEntry.energy !== undefined) {
          energyScores.push(Number(checkinEntry.energy));
        }
      }
    }
    const monthAvgMood =
      moodScores.length > 0
        ? Math.round((moodScores.reduce((a, b) => a + b, 0) / moodScores.length) * 10) / 10
        : null;
    const monthAvgEnergy =
      energyScores.length > 0
        ? Math.round((energyScores.reduce((a, b) => a + b, 0) / energyScores.length) * 10) / 10
        : null;

    const habitBreakdowns = [];
    for (const habit of orderedHabits) {
      const rule = ruleById.get(habit.id);
      const habitCompletedSet = completedDatesByHabit.get(habit.id) || new Set();
      const habitSkippedSet = skippedDatesByHabit.get(habit.id) || new Set();

      let completedMonth = 0;
      let dueMonth = 0;
      let skippedMonth = 0;
      for (let dayNum = 1; dayNum <= lastDay; dayNum += 1) {
        const curIso = `${targetYear}-${monthPadded}-${String(dayNum).padStart(2, "0")}`;
        const isDue = isHabitDueOnDate(rule, curIso);
        const hideArchived = curIso >= todayIso && rule.isArchived;
        const isDone = !hideArchived && habitCompletedSet.has(curIso);
        const isSkip = !hideArchived && !isDone && habitSkippedSet.has(curIso);
        if (isDue) {
          dueMonth += 1;
          if (isDone) {
            completedMonth += 1;
          } else if (isSkip) {
            skippedMonth += 1;
          }
        } else if (isDone) {
          dueMonth += 1;
          completedMonth += 1;
        } else if (isSkip) {
          skippedMonth += 1;
        }
      }

      if (rule.isArchived && dueMonth === 0 && completedMonth === 0 && skippedMonth === 0) {
        continue;
      }

      const { currentStreak: habitCur, longestStreak: habitBest } = calculateHabitStreaks(
        rule,
        habitCompletedSet,
        habitSkippedSet,
        todayIso
      );
      const targetVal = Math.max(1, Number(habit.target_value) || 1);
      const heatmap = calculateHabitHeatmap84d(
        rule,
        logByHabitDate.get(habit.id) || new Map(),
        targetVal,
        todayIso
      );

      habitBreakdowns.push({
        habit_id: habit.id,
        name: habit.name,
        category: habit.category || null,
        routine_group: normalizeRoutineGroup(habit.routine_group),
        target_value: targetVal,
        target_unit: habit.target_unit || null,
        is_archived: rule.isArchived,
        completed: completedMonth,
        due: dueMonth,
        skipped: skippedMonth,
        completion_rate: calculatePercentage(completedMonth, dueMonth),
        current_streak: habitCur,
        longest_streak: habitBest,
        heatmap,
      });
    }

    return {
      year: targetYear,
      month: targetMonth,
      today_date: todayIso,
      summary: {
        current_streak: currentStreak,
        longest_streak: longestStreak,
        month_completion_rate: monthlyPercent,
        total_completed_all_time: totalCompletedAllTime,
        total_completed_month: monthlyCompleted,
        month_avg_mood: monthAvgMood,
        month_avg_energy: monthAvgEnergy,
        best_weekday: bestWeekday,
      },
      weekday_productivity: weekdayProductivity,
      habits: habitBreakdowns,
    };
  },

  upsertLog(payload = {}) {
    const store = requireInitializedStore();
    const habitId = Number(payload.habit_id);
    const logDate = String(payload.log_date || "").trim();
    const parsedLogDate = parseLocalIsoDate(logDate);
    const targetHabit = store.habits.find((item) => item.id === habitId);
    if (!targetHabit) {
      throw new Error("Habit not found.");
    }

    let targetLog = store.logs.find(
      (entry) => entry.habit_id === habitId && entry.log_date === logDate
    );

    const prevSkipped = targetLog ? Boolean(targetLog.is_skipped) : false;
    const { nextCompleted, nextProgress, nextSkipped } = resolveNextSandboxLogState(
      targetHabit,
      targetLog,
      payload
    );

    if (nextSkipped && !prevSkipped) {
      const skippedDates = getSkippedDatesInMonthSet(
        store,
        parsedLogDate.getFullYear(),
        parsedLogDate.getMonth() + 1
      );
      if (!skippedDates.has(logDate) && skippedDates.size >= MONTHLY_SKIP_DATE_LIMIT) {
        throw new Error(
          `Monthly streak freeze limit reached (${MONTHLY_SKIP_DATE_LIMIT} excused dates per month).`
        );
      }
    }

    if (!targetLog) {
      targetLog = {
        id: store.nextLogId,
        user_id: store.user.id,
        habit_id: habitId,
        log_date: logDate,
        completed: nextCompleted,
        progress_value: nextProgress,
        is_skipped: nextSkipped,
        doc_link: normalizeOptionalText(payload.doc_link),
        note: normalizeOptionalText(payload.note),
      };
      store.nextLogId += 1;
      store.logs.push(targetLog);
    } else {
      targetLog.completed = nextCompleted;
      targetLog.progress_value = nextProgress;
      targetLog.is_skipped = nextSkipped;
      if ("doc_link" in payload) {
        targetLog.doc_link = normalizeOptionalText(payload.doc_link);
      }
      if ("note" in payload) {
        targetLog.note = normalizeOptionalText(payload.note);
      }
    }

    const todayIso = getSandboxTodayIso();
    const { rules } = buildHabitRules(store);
    const completedIdsOnDay = new Set(
      store.logs
        .filter((entry) => entry.log_date === logDate && entry.completed && !entry.is_skipped)
        .map((entry) => entry.habit_id)
    );
    const { completedCount, totalCount, percent } = calculateScheduledDailyTally(
      rules,
      logDate,
      completedIdsOnDay,
      todayIso
    );
    const updatedSkipsUsed = getSkippedDatesInMonthSet(
      store,
      parsedLogDate.getFullYear(),
      parsedLogDate.getMonth() + 1
    ).size;

    return {
      log: deepCloneJson(targetLog),
      daily_progress_percent: percent,
      completed_count: completedCount,
      total_count: totalCount,
      skips_used_month: updatedSkipsUsed,
      skips_limit_month: MONTHLY_SKIP_DATE_LIMIT,
    };
  },

  getCheckin(dateString) {
    const store = requireInitializedStore();
    const found = store.checkins.find(
      (entry) => String(entry.checkin_date) === dateString
    );
    if (!found) {
      return {
        checkin_date: dateString,
        mood: null,
        energy: null,
        updated_at: null,
      };
    }
    return deepCloneJson(found);
  },

  upsertCheckin(dateString, payload = {}) {
    const store = requireInitializedStore();
    const cleanedDate = String(dateString || "").trim();
    let existing = store.checkins.find(
      (entry) => String(entry.checkin_date) === cleanedDate
    );

    const nextMood =
      "mood" in payload
        ? validateOptionalRating(payload.mood, "Mood")
        : existing?.mood ?? null;
    const nextEnergy =
      "energy" in payload
        ? validateOptionalRating(payload.energy, "Energy")
        : existing?.energy ?? null;

    if (!existing) {
      existing = {
        checkin_date: cleanedDate,
        mood: nextMood,
        energy: nextEnergy,
        updated_at: new Date().toISOString(),
      };
      store.checkins.push(existing);
    } else {
      existing.mood = nextMood;
      existing.energy = nextEnergy;
      existing.updated_at = new Date().toISOString();
    }

    return deepCloneJson(existing);
  },

  downloadCsvExport({ startDate = null, endDate = null } = {}) {
    const store = requireInitializedStore();
    if (startDate && endDate && startDate > endDate) {
      throw new Error("start_date must be less than or equal to end_date.");
    }

    const habitById = new Map(store.habits.map((habit) => [habit.id, habit]));
    const matchingRows = [];

    for (const logEntry of store.logs) {
      const habit = habitById.get(logEntry.habit_id);
      if (!habit) {
        continue;
      }
      if (startDate && logEntry.log_date < startDate) {
        continue;
      }
      if (endDate && logEntry.log_date > endDate) {
        continue;
      }
      matchingRows.push({ logEntry, habit });
    }

    matchingRows.sort((left, right) => {
      if (left.logEntry.log_date !== right.logEntry.log_date) {
        return left.logEntry.log_date < right.logEntry.log_date ? 1 : -1;
      }
      return left.habit.name.localeCompare(right.habit.name);
    });

    const csvLines = [
      "date,habit_name,category,routine_group,completed,is_skipped,progress_value,target_value,target_unit,note,doc_link",
    ];
    for (const { logEntry, habit } of matchingRows) {
      const targetVal = Math.max(1, Number(habit.target_value) || 1);
      const isSkipped = Boolean(logEntry.is_skipped);
      const isCompleted = isSkipped ? false : Boolean(logEntry.completed);
      const rawProg = Number(logEntry.progress_value) || 0;
      const resolvedProg = isSkipped
        ? 0
        : rawProg > 0
        ? rawProg
        : isCompleted
        ? targetVal
        : 0;

      csvLines.push(
        [
          sanitizeCsvField(logEntry.log_date, false),
          sanitizeCsvField(habit.name, true),
          sanitizeCsvField(habit.category, true),
          sanitizeCsvField(normalizeRoutineGroup(habit.routine_group), true),
          isCompleted ? "true" : "false",
          isSkipped ? "true" : "false",
          String(resolvedProg),
          String(targetVal),
          sanitizeCsvField(habit.target_unit, true),
          sanitizeCsvField(logEntry.note, true),
          sanitizeCsvField(logEntry.doc_link, false),
        ].join(",")
      );
    }

    const csvPayload = `${UTF8_BOM}${csvLines.join("\r\n")}\r\n`;
    const blob = new Blob([csvPayload], { type: "text/csv;charset=utf-8;" });
    const filename = buildExportFilename(startDate, endDate);
    return { blob, filename };
  },
};
