export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const WEEKDAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

export const SHORT_WEEKDAY_NAMES = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
];

export const FULL_WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function formatLocalIsoDate(dateObject) {
  const year = dateObject.getFullYear();
  const month = String(dateObject.getMonth() + 1).padStart(2, "0");
  const day = String(dateObject.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseLocalIsoDate(dateString) {
  const [yearPart, monthPart, dayPart] = dateString.split("-").map(Number);
  return new Date(yearPart, monthPart - 1, dayPart);
}

export function getTodayIsoDate(dayCutoffHour = null) {
  const now = new Date();
  const rawCutoff =
    dayCutoffHour !== null && dayCutoffHour !== undefined
      ? Number(dayCutoffHour)
      : Number(appState?.currentUser?.day_cutoff_hour || 0);
  const clampedCutoff = Math.max(0, Math.min(4, Number.isFinite(rawCutoff) ? rawCutoff : 0));
  if (clampedCutoff > 0 && now.getHours() < clampedCutoff) {
    now.setDate(now.getDate() - 1);
  }
  return formatLocalIsoDate(now);
}

export function addDaysToIsoDate(dateString, dayOffset) {
  const parsedDate = parseLocalIsoDate(dateString);
  parsedDate.setDate(parsedDate.getDate() + dayOffset);
  return formatLocalIsoDate(parsedDate);
}

export function getWeekDatesForIso(dateString) {
  const targetDate = parseLocalIsoDate(dateString);
  const sundayOffset = targetDate.getDay();
  const sundayDate = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate() - sundayOffset
  );

  const weekDates = [];
  for (let i = 0; i < 7; i += 1) {
    const currentDay = new Date(
      sundayDate.getFullYear(),
      sundayDate.getMonth(),
      sundayDate.getDate() + i
    );
    weekDates.push(formatLocalIsoDate(currentDay));
  }
  return weekDates;
}

export function formatSelectedDateHeading(dateString) {
  const parsedDate = parseLocalIsoDate(dateString);
  const weekdayName = FULL_WEEKDAY_NAMES[parsedDate.getDay()];
  const dayNumber = parsedDate.getDate();
  const shortMonth = SHORT_MONTH_NAMES[parsedDate.getMonth()];
  const yearNumber = parsedDate.getFullYear();
  return `${weekdayName} \u2013 ${dayNumber} ${shortMonth} ${yearNumber}`;
}

export function formatShortDayMonth(dateString) {
  const parsedDate = parseLocalIsoDate(dateString);
  return `${parsedDate.getDate()} ${SHORT_MONTH_NAMES[parsedDate.getMonth()]}`;
}

export function formatShortWeekdayDate(dateString) {
  const parsedDate = parseLocalIsoDate(dateString);
  const shortWeekday = SHORT_WEEKDAY_NAMES[parsedDate.getDay()];
  return `${shortWeekday}, ${parsedDate.getDate()} ${SHORT_MONTH_NAMES[parsedDate.getMonth()]}`;
}

export function escapeHtml(rawValue) {
  if (rawValue === null || rawValue === undefined) {
    return "";
  }
  return String(rawValue)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeSafeExternalUrl(rawUrl) {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(trimmed)) {
    return null;
  }
  return `https://${trimmed}`;
}

export function formatPercentValue(percentValue) {
  const numericValue = Number(percentValue) || 0;
  return Number.isInteger(numericValue)
    ? `${numericValue}%`
    : `${numericValue.toFixed(1)}%`;
}

export const THEME_STORAGE_KEY = "fazztracker_theme";

export const THEME_PRESETS = [
  {
    key: "ios_dark",
    label: "iOS Dark",
    swatches: ["#000000", "#1C1C1E", "#FF453A"],
  },
  {
    key: "clean_paper",
    label: "Clean Paper",
    swatches: ["#F2F2F7", "#FFFFFF", "#FF3B30"],
  },
  {
    key: "midnight_ocean",
    label: "Midnight Ocean",
    swatches: ["#08101D", "#101C30", "#38BDF8"],
  },
  {
    key: "matcha_forest",
    label: "Matcha Forest",
    swatches: ["#0B1410", "#13221B", "#34D399"],
  },
  {
    key: "espresso_warm",
    label: "Espresso Warm",
    swatches: ["#14100D", "#211A15", "#F59E0B"],
  },
  {
    key: "nordic_sand",
    label: "Nordic Sand",
    swatches: ["#F5F0E6", "#FFFDF8", "#D96B38"],
  },
];

const ALLOWED_THEME_KEYS = new Set(THEME_PRESETS.map((preset) => preset.key));

export function resolveValidThemeKey(candidateKey) {
  return ALLOWED_THEME_KEYS.has(candidateKey) ? candidateKey : "ios_dark";
}

export function getCachedThemePreference() {
  try {
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    return resolveValidThemeKey(storedTheme);
  } catch {
    return "ios_dark";
  }
}

export function applyThemePreference(themeKey, { persistToStorage = true } = {}) {
  const resolvedTheme = resolveValidThemeKey(themeKey);
  document.documentElement.setAttribute("data-theme", resolvedTheme);
  appState.activeTheme = resolvedTheme;
  const matchedPreset = THEME_PRESETS.find((preset) => preset.key === resolvedTheme);
  const metaThemeEl = document.getElementById("meta-theme-color");
  if (metaThemeEl && matchedPreset?.swatches?.[0]) {
    metaThemeEl.setAttribute("content", matchedPreset.swatches[0]);
  }
  if (persistToStorage) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, resolvedTheme);
    } catch {
      // Ignore storage write failures in restricted browsing modes.
    }
  }
  return resolvedTheme;
}

export function getExportDateRange(rangeKey) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  if (rangeKey === "this_month") {
    const monthPadded = String(currentMonth).padStart(2, "0");
    const lastDay = new Date(currentYear, currentMonth, 0).getDate();
    return {
      startDate: `${currentYear}-${monthPadded}-01`,
      endDate: `${currentYear}-${monthPadded}-${String(lastDay).padStart(2, "0")}`,
    };
  }

  if (rangeKey === "this_year") {
    return {
      startDate: `${currentYear}-01-01`,
      endDate: `${currentYear}-12-31`,
    };
  }

  return {
    startDate: null,
    endDate: null,
  };
}

export const SCHEDULE_WEEKDAYS = [
  { day: 0, label: "Mon" },
  { day: 1, label: "Tue" },
  { day: 2, label: "Wed" },
  { day: 3, label: "Thu" },
  { day: 4, label: "Fri" },
  { day: 5, label: "Sat" },
  { day: 6, label: "Sun" },
];

export const SCHEDULE_PRESETS = [
  { key: "every_day", label: "Every day", days: [0, 1, 2, 3, 4, 5, 6] },
  { key: "weekdays", label: "Weekdays", days: [0, 1, 2, 3, 4] },
  { key: "three_x", label: "3x/wk", days: [0, 2, 4] },
];

export const ROUTINE_GROUPS = [
  { key: "morning", label: "Morning", order: 0 },
  { key: "afternoon", label: "Afternoon", order: 1 },
  { key: "evening", label: "Evening", order: 2 },
  { key: "anytime", label: "Anytime", order: 3 },
];

export const ROUTINE_ORDER_MAP = {
  morning: 0,
  afternoon: 1,
  evening: 2,
  anytime: 3,
};

export function formatRoutineGroupLabel(routineKey) {
  const normalized = String(routineKey || "anytime").trim().toLowerCase();
  const found = ROUTINE_GROUPS.find((group) => group.key === normalized);
  return found ? found.label : "Anytime";
}

export const MOOD_OPTIONS = [
  { value: 1, label: "1", hint: "Rough" },
  { value: 2, label: "2", hint: "Low" },
  { value: 3, label: "3", hint: "Steady" },
  { value: 4, label: "4", hint: "Good" },
  { value: 5, label: "5", hint: "Great" },
];

export const ENERGY_OPTIONS = [
  { value: 1, label: "1", hint: "Drained" },
  { value: 2, label: "2", hint: "Low" },
  { value: 3, label: "3", hint: "Moderate" },
  { value: 4, label: "4", hint: "High" },
  { value: 5, label: "5", hint: "Peak" },
];

export function formatScheduleSummary(scheduleDays) {
  if (!Array.isArray(scheduleDays) || scheduleDays.length === 0 || scheduleDays.length === 7) {
    return "Every day";
  }
  const sorted = [...new Set(scheduleDays)].sort((a, b) => a - b);
  const joinedKey = sorted.join(",");
  if (joinedKey === "0,1,2,3,4") {
    return "Weekdays";
  }
  if (joinedKey === "5,6") {
    return "Weekends";
  }
  const labelMap = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return sorted.map((dayIndex) => labelMap[dayIndex] || "").filter(Boolean).join(", ");
}

export function detectBrowserTimezone() {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return resolved && typeof resolved === "string" ? resolved.trim() : null;
  } catch {
    return null;
  }
}

export const ALL_CATEGORIES_FILTER = "__all__";
export const UNCATEGORIZED_FILTER = "__uncategorized__";

export function buildCategoryFilterModel(habitsList, requestedFilterKey) {
  const safeList = Array.isArray(habitsList) ? habitsList : [];
  const categoryCounts = new Map();
  let uncategorizedCount = 0;

  for (const item of safeList) {
    const cleanedCategory = item?.category ? String(item.category).trim() : "";
    if (cleanedCategory) {
      categoryCounts.set(cleanedCategory, (categoryCounts.get(cleanedCategory) || 0) + 1);
    } else {
      uncategorizedCount += 1;
    }
  }

  const sortedCategories = [...categoryCounts.keys()].sort((left, right) =>
    left.localeCompare(right)
  );

  if (sortedCategories.length === 0) {
    return {
      shouldRenderBar: false,
      activeFilterKey: ALL_CATEGORIES_FILTER,
      activeCategoryLabel: null,
      options: [],
      matchesHabit: () => true,
    };
  }

  const options = [
    {
      key: ALL_CATEGORIES_FILTER,
      label: "All",
      count: safeList.length,
    },
    ...sortedCategories.map((categoryName) => ({
      key: `cat:${categoryName}`,
      label: categoryName,
      count: categoryCounts.get(categoryName) || 0,
    })),
  ];

  if (uncategorizedCount > 0) {
    options.push({
      key: UNCATEGORIZED_FILTER,
      label: "Uncategorized",
      count: uncategorizedCount,
    });
  }

  const matchedOption = options.find((opt) => opt.key === requestedFilterKey);
  const activeFilterKey = matchedOption ? matchedOption.key : ALL_CATEGORIES_FILTER;
  const activeCategoryLabel =
    activeFilterKey === ALL_CATEGORIES_FILTER ? null : matchedOption.label;

  const matchesHabit = (habitItem) => {
    if (activeFilterKey === ALL_CATEGORIES_FILTER) {
      return true;
    }
    const cleanedCategory = habitItem?.category ? String(habitItem.category).trim() : "";
    if (activeFilterKey === UNCATEGORIZED_FILTER) {
      return !cleanedCategory;
    }
    return `cat:${cleanedCategory}` === activeFilterKey;
  };

  return {
    shouldRenderBar: true,
    activeFilterKey,
    activeCategoryLabel,
    options,
    matchesHabit,
  };
}

export function getUserInitial(nameOrEmail) {
  const cleaned = String(nameOrEmail || "").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() : "U";
}

const initialToday = new Date();

export const appState = {
  currentUser: null,
  activeTheme: getCachedThemePreference(),
  selectedExportRange: "this_month",
  authTab: "login",
  currentView: "year",
  daySubMode: "checklist",
  selectedYear: initialToday.getFullYear(),
  selectedMonth: initialToday.getMonth() + 1,
  selectedDate: formatLocalIsoDate(initialToday),
  selectedCategoryFilter: ALL_CATEGORIES_FILTER,
  selectedInsightsHabitId: null,
  selectedHabitsRoutineFilter: "all",
  activeHabitsCount: 0,
  expandedHabitIds: new Set(),
  isRestDayGroupOpen: false,
  editingHabitId: null,
  confirmDeleteHabitId: null,
  createScheduleDays: [0, 1, 2, 3, 4, 5, 6],
  createRoutineGroup: "anytime",
  createHabitType: "checkbox",
  createTargetValue: 8,
  createTargetUnit: "",
  editScheduleDays: [0, 1, 2, 3, 4, 5, 6],
  editRoutineGroup: "anytime",
  editHabitType: "checkbox",
  editTargetValue: 8,
  editTargetUnit: "",
  isModalOpen: false,
  isAccountModalOpen: false,
  pendingDemoSeedHabits: null,
  isConfirmingDeleteAccount: false,
};
