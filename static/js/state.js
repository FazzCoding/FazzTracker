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

export function getTodayIsoDate() {
  return formatLocalIsoDate(new Date());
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

export function applyThemePreference(themeKey) {
  const resolvedTheme = resolveValidThemeKey(themeKey);
  document.documentElement.setAttribute("data-theme", resolvedTheme);
  appState.activeTheme = resolvedTheme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, resolvedTheme);
  } catch {
    // Ignore storage write failures in restricted browsing modes.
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
  expandedHabitIds: new Set(),
  isRestDayGroupOpen: false,
  editingHabitId: null,
  confirmDeleteHabitId: null,
  createScheduleDays: [0, 1, 2, 3, 4, 5, 6],
  editScheduleDays: [0, 1, 2, 3, 4, 5, 6],
  isModalOpen: false,
  isAccountModalOpen: false,
};
