import {
  api,
  clearAuthToken,
  getAuthToken,
  setAuthToken,
  setUnauthorizedHandler,
} from "./api.js";
import {
  ALL_CATEGORIES_FILTER,
  ROUTINE_GROUPS,
  SCHEDULE_PRESETS,
  SCHEDULE_WEEKDAYS,
  SHORT_MONTH_NAMES,
  THEME_PRESETS,
  appState,
  applyThemePreference,
  detectBrowserTimezone,
  escapeHtml,
  formatPercentValue,
  formatRoutineGroupLabel,
  formatScheduleSummary,
  formatSelectedDateHeading,
  getCachedThemePreference,
  getExportDateRange,
  getTodayIsoDate,
  getUserInitial,
  parseLocalIsoDate,
  resolveValidThemeKey,
} from "./state.js";
import { focusTimer } from "./focusTimer.js";
import { renderAuthView } from "./views/authView.js";
import {
  buildDailyCheckinWidgetHtml,
  patchWeeklyAnalyticsDom,
  recomputeWeekAnalytics,
  renderDayView,
  updateOptimisticDailyBar,
} from "./views/dayView.js";
import { renderMonthView } from "./views/monthView.js";
import { renderYearView } from "./views/yearView.js";
import { renderInsightsView } from "./views/insightsView.js";

const PRESET_CATALOG = [
  {
    key: "daily_essentials",
    title: "Daily Essentials (8 habits)",
    summary:
      "Membersihkan kamar, Sarapan, Olahraga, Membuang sampah, Belajar, Berbagi kebaikan, Ibadah, Melakukan hobi",
  },
  {
    key: "student_focus",
    title: "Student Focus (5 habits)",
    summary:
      "Deep Work 2 Jam, Review Materi Kuliah, Latihan Coding, Baca 10 Halaman, Tidur Sebelum 23.00",
  },
  {
    key: "wellness",
    title: "Wellness (5 habits)",
    summary:
      "Minum 2L Air, Olahraga 30 Menit, Sarapan Sehat, Jalan 5.000 Langkah, Tanpa Layar Sebelum Tidur",
  },
];

const appLayout = document.getElementById("app-layout");
const appSidebar = document.getElementById("app-sidebar");
const appWorkspace = document.getElementById("app-workspace");
const appRoot = document.getElementById("app-root");
const todayGlancePanel = document.getElementById("today-glance-panel");
const mobileTopBar = document.getElementById("mobile-top-bar");
const mobileBottomNav = document.getElementById("mobile-bottom-nav");
const focusTimerContainer = document.getElementById("focus-timer-widget");
const demoSandboxBanner = document.getElementById("demo-sandbox-banner");

const sidebarRoleBadge = document.getElementById("sidebar-role-badge");
const mobileRoleBadge = document.getElementById("mobile-role-badge");
const sidebarHabitsCount = document.getElementById("sidebar-habits-count");
const sidebarAccountInitial = document.getElementById("sidebar-account-initial");
const sidebarAccountName = document.getElementById("sidebar-account-name");
const sidebarAccountSub = document.getElementById("sidebar-account-sub");
const mobileAccountInitial = document.getElementById("mobile-account-initial");
const mobileAccountName = document.getElementById("mobile-account-name");

const modalBackdrop = document.getElementById("habit-modal-backdrop");
const modalBody = document.getElementById("habit-modal-body");
const accountModalBackdrop = document.getElementById("account-modal-backdrop");
const accountModalPanel = document.getElementById("account-modal-panel");
const accountModalBody = document.getElementById("account-modal-body");
const toastBanner = document.getElementById("toast-banner");

let activeDaySnapshot = null;
let activeWeekSnapshot = null;
let activeInsightsSnapshot = null;
let glanceTodaySnapshot = null;
let glanceCurrentMonthSnapshot = null;
const inFlightMatrixCells = new Set();
let cachedModalHabits = [];
let adminConsoleUsers = [];
let isLoadingAdminUsers = false;
let adminUsersError = "";
let confirmDeleteUserId = null;
let toastTimerId = null;
let isAuthSubmitting = false;

function showToast(messageText, isError = false) {
  if (!toastBanner) {
    return;
  }
  toastBanner.textContent = messageText;
  toastBanner.classList.toggle("is-error", isError);
  toastBanner.hidden = false;

  if (toastTimerId !== null) {
    window.clearTimeout(toastTimerId);
  }
  toastTimerId = window.setTimeout(() => {
    toastBanner.hidden = true;
  }, 3000);
}

function resolveActiveNavKey() {
  if (appState.currentView === "year") {
    return "year";
  }
  if (appState.currentView === "month") {
    return "month";
  }
  if (appState.currentView === "insights") {
    return "insights";
  }
  return appState.daySubMode === "weekly" ? "weekly" : "today";
}

function updateActiveHabitsCountBadge(nextCount) {
  if (typeof nextCount === "number" && Number.isFinite(nextCount) && nextCount >= 0) {
    appState.activeHabitsCount = nextCount;
  }
  if (sidebarHabitsCount) {
    sidebarHabitsCount.textContent = String(appState.activeHabitsCount || 0);
  }
}

function syncNavigationChrome() {
  const user = appState.currentUser;
  const isAuthenticated = Boolean(user);
  const isDemoMode = Boolean(user?.is_demo);
  const isAdminMode = Boolean(user?.is_admin && !isDemoMode);
  const shouldShowGlance =
    isAuthenticated &&
    (appState.currentView === "year" || appState.currentView === "month");

  appLayout?.classList.toggle("is-unauthenticated", !isAuthenticated);
  appWorkspace?.classList.toggle("has-glance-panel", shouldShowGlance);

  if (appSidebar) {
    appSidebar.hidden = !isAuthenticated;
  }
  if (mobileTopBar) {
    mobileTopBar.hidden = !isAuthenticated;
  }
  if (mobileBottomNav) {
    mobileBottomNav.hidden = !isAuthenticated;
  }
  if (todayGlancePanel) {
    todayGlancePanel.hidden = !shouldShowGlance;
  }
  if (demoSandboxBanner) {
    demoSandboxBanner.hidden = !isDemoMode;
  }

  let roleLabel = "";
  if (isAdminMode) {
    roleLabel = "Admin";
  } else if (isDemoMode) {
    roleLabel = "Demo Sandbox";
  }

  for (const badgeEl of [sidebarRoleBadge, mobileRoleBadge]) {
    if (!badgeEl) {
      continue;
    }
    if (isAuthenticated && roleLabel) {
      badgeEl.textContent = roleLabel;
      badgeEl.hidden = false;
    } else {
      badgeEl.textContent = "";
      badgeEl.hidden = true;
    }
  }

  if (isAuthenticated) {
    const initialChar = getUserInitial(user.name || user.email);
    if (sidebarAccountInitial) {
      sidebarAccountInitial.textContent = initialChar;
    }
    if (sidebarAccountName) {
      sidebarAccountName.textContent = user.name || "Account";
    }
    if (sidebarAccountSub) {
      sidebarAccountSub.textContent = isDemoMode
        ? "Demo Sandbox \u00B7 Settings"
        : user.email;
    }
    if (mobileAccountInitial) {
      mobileAccountInitial.textContent = initialChar;
    }
    if (mobileAccountName) {
      mobileAccountName.textContent = user.name || "Account";
    }
    updateActiveHabitsCountBadge();
  }

  const activeNavKey = resolveActiveNavKey();
  document.querySelectorAll("[data-shell-nav]").forEach((navBtn) => {
    const isMatch = isAuthenticated && navBtn.dataset.shellNav === activeNavKey;
    navBtn.classList.toggle("is-active", isMatch);
    if (isMatch) {
      navBtn.setAttribute("aria-current", "page");
    } else {
      navBtn.removeAttribute("aria-current");
    }
  });
}

function syncFocusTimerButtonHighlights() {
  const activeSession = focusTimer.getActiveHabitSession();
  const todayIso = glanceTodaySnapshot?.date || getTodayIsoDate();

  document.querySelectorAll('[data-action="start-focus-timer"]').forEach((btn) => {
    const isMatch =
      Boolean(activeSession) &&
      Number(btn.dataset.habitId) === activeSession.habitId &&
      appState.selectedDate === activeSession.targetDateIso;
    btn.classList.toggle("is-timer-active", isMatch);
  });

  document.querySelectorAll('[data-glance-action="start-focus"]').forEach((btn) => {
    const isMatch =
      Boolean(activeSession) &&
      Number(btn.dataset.habitId) === activeSession.habitId &&
      todayIso === activeSession.targetDateIso;
    btn.classList.toggle("is-timer-active", isMatch);
  });
}

function renderTodayGlancePanel() {
  if (!todayGlancePanel || !appState.currentUser) {
    return;
  }
  const shouldShow =
    appState.currentView === "year" || appState.currentView === "month";
  if (!shouldShow || !glanceTodaySnapshot) {
    return;
  }

  const isUnrestricted = Boolean(
    appState.currentUser.is_admin || appState.currentUser.is_demo
  );
  const todayIso = glanceTodaySnapshot.date || getTodayIsoDate();
  const parsedToday = parseLocalIsoDate(todayIso);
  const shortMonthName = SHORT_MONTH_NAMES[parsedToday.getMonth()];
  const activeFocusSession = focusTimer.getActiveHabitSession();
  const activeFocusTodayId =
    activeFocusSession && activeFocusSession.targetDateIso === todayIso
      ? activeFocusSession.habitId
      : null;

  const doneCount = glanceTodaySnapshot.completed_count || 0;
  const dueCount = glanceTodaySnapshot.total_count || 0;
  const todayPercent = glanceTodaySnapshot.daily_progress_percent || 0;

  const skipsLimit = Number(glanceTodaySnapshot.skips_limit_month) || 2;
  const skipsUsed = Number(glanceTodaySnapshot.skips_used_month) || 0;
  const skipsRemaining = Math.max(0, skipsLimit - skipsUsed);

  const currentStreak = glanceCurrentMonthSnapshot?.current_streak || 0;
  const longestStreak = glanceCurrentMonthSnapshot?.longest_streak || 0;
  const monthRate = glanceCurrentMonthSnapshot?.monthly_progress_percent || 0;
  const streakText = currentStreak === 1 ? "1 day" : `${currentStreak} days`;

  const allTodayHabits = Array.isArray(glanceTodaySnapshot.habits)
    ? glanceTodaySnapshot.habits
    : [];
  const todayAlreadyHasSkip = allTodayHabits.some((item) => Boolean(item.is_skipped));
  const scheduledTodayHabits = allTodayHabits.filter(
    (item) =>
      item.is_scheduled !== false ||
      item.completed ||
      item.is_skipped ||
      (Number(item.progress_value) || 0) > 0
  );

  const buildGlanceHabitRowHtml = (habitItem) => {
    const isSkipped = Boolean(habitItem.is_skipped);
    const isChecked = !isSkipped && Boolean(habitItem.completed);
    const targetVal = Math.max(1, Number(habitItem.target_value) || 1);
    const isCounterHabit = targetVal > 1;
    const progressVal = isSkipped
      ? 0
      : Math.max(0, Number(habitItem.progress_value) || (isChecked ? targetVal : 0));
    const unitSuffix = habitItem.target_unit ? ` ${habitItem.target_unit}` : "";

    const isFocusActive = activeFocusTodayId === habitItem.habit_id;
    const categoryTag = habitItem.category
      ? `<span class="glance-cat-tag">${escapeHtml(habitItem.category)}</span>`
      : "";
    const skippedTag = isSkipped
      ? `<span class="skipped-status-badge">Skipped</span>`
      : "";

    let counterHtml = "";
    if (isCounterHabit && !isSkipped) {
      const pillStateClass = isChecked
        ? "is-target-met"
        : progressVal > 0
        ? "is-in-progress"
        : "";
      counterHtml = `
        <div class="counter-stepper-group is-compact" role="group" aria-label="Counter for ${escapeHtml(habitItem.name)}">
          <button
            type="button"
            class="counter-step-btn"
            data-glance-action="step-counter"
            data-habit-id="${habitItem.habit_id}"
            data-delta="-1"
            aria-label="Decrease ${escapeHtml(habitItem.name)}"
            ${progressVal <= 0 ? "disabled" : ""}
          >&minus;</button>
          <span class="counter-progress-pill ${pillStateClass}">${progressVal}/${targetVal}${escapeHtml(unitSuffix)}</span>
          <button
            type="button"
            class="counter-step-btn"
            data-glance-action="step-counter"
            data-habit-id="${habitItem.habit_id}"
            data-delta="1"
            aria-label="Increase ${escapeHtml(habitItem.name)}"
          >+</button>
        </div>
      `;
    } else if (isCounterHabit && isSkipped) {
      counterHtml = `<span class="counter-progress-pill is-skipped-pill">0/${targetVal}${escapeHtml(unitSuffix)}</span>`;
    }

    const isQuotaExhausted = !isSkipped && !todayAlreadyHasSkip && skipsRemaining <= 0;
    const skipTitle = isSkipped
      ? "Clear excused skip"
      : isQuotaExhausted
      ? `Monthly streak freeze limit used (${skipsLimit}/${skipsLimit} dates)`
      : `Excused Skip (${skipsRemaining}/${skipsLimit} freeze dates left this month)`;

    const skipBtnHtml =
      !habitItem.is_archived && habitItem.is_active !== false
        ? `
          <button
            type="button"
            class="row-icon-btn row-skip-btn is-compact ${isSkipped ? "is-active-skip" : ""}"
            data-glance-action="toggle-skip"
            data-habit-id="${habitItem.habit_id}"
            data-currently-skipped="${isSkipped}"
            title="${escapeHtml(skipTitle)}"
            aria-pressed="${isSkipped}"
            ${isQuotaExhausted ? "disabled" : ""}
          >
            ${isSkipped ? "Unskip" : "Skip"}
          </button>
        `
        : "";

    const focusBtnHtml =
      !isChecked && !isSkipped && !habitItem.is_archived && habitItem.is_active !== false
        ? `
          <button
            type="button"
            class="glance-focus-btn ${isFocusActive ? "is-timer-active" : ""}"
            data-glance-action="start-focus"
            data-habit-id="${habitItem.habit_id}"
            data-habit-name="${escapeHtml(habitItem.name)}"
            title="Start Focus Timer for ${escapeHtml(habitItem.name)}"
            aria-label="Start Focus Timer for ${escapeHtml(habitItem.name)}"
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2.8 2L10 6L2.8 10V2Z" fill="currentColor"/>
            </svg>
          </button>
        `
        : "";

    const rowClasses = ["glance-habit-row", "glance-item"];
    if (isChecked) {
      rowClasses.push("is-completed");
    }
    if (isSkipped) {
      rowClasses.push("is-skipped");
    }

    const badgesHtml = `${skippedTag}${categoryTag}`;
    const hasControls = Boolean(counterHtml || skipBtnHtml || focusBtnHtml);

    return `
      <div class="${rowClasses.join(" ")}" data-glance-row="${habitItem.habit_id}">
        <div class="glance-item-top">
          <label class="glance-check-label">
            <input
              type="checkbox"
              class="habit-checkbox glance-checkbox"
              data-glance-action="toggle-habit"
              data-habit-id="${habitItem.habit_id}"
              ${isChecked ? "checked" : ""}
            >
            <span class="glance-habit-name">${escapeHtml(habitItem.name)}</span>
          </label>
          ${badgesHtml ? `<div class="glance-item-badges">${badgesHtml}</div>` : ""}
        </div>
        ${
          hasControls
            ? `
              <div class="glance-row-controls">
                ${counterHtml}
                ${skipBtnHtml}
                ${focusBtnHtml}
              </div>
            `
            : ""
        }
      </div>
    `;
  };

  let checklistBodyHtml = "";
  if (allTodayHabits.length === 0) {
    checklistBodyHtml = `
      <div class="glance-empty-box">
        <p>No active habits yet.</p>
        <button type="button" class="btn-secondary btn-compact" data-glance-action="open-habits">
          Habits &amp; Presets
        </button>
      </div>
    `;
  } else if (scheduledTodayHabits.length === 0) {
    checklistBodyHtml = `
      <div class="glance-empty-box">
        <p>Rest day &mdash; no habits scheduled for today.</p>
      </div>
    `;
  } else {
    const routineGroupsHtml = ROUTINE_GROUPS.map((group) => {
      const groupHabits = scheduledTodayHabits.filter(
        (item) => (item.routine_group || "anytime") === group.key
      );
      if (groupHabits.length === 0) {
        return "";
      }
      const groupDone = groupHabits.filter(
        (item) => item.completed && !item.is_skipped
      ).length;
      return `
        <div class="glance-routine-group">
          <div class="glance-routine-header">
            <span class="glance-routine-title">${escapeHtml(group.label)}</span>
            <span class="glance-routine-count">${groupDone}/${groupHabits.length}</span>
          </div>
          <div class="glance-checklist">
            ${groupHabits.map(buildGlanceHabitRowHtml).join("")}
          </div>
        </div>
      `;
    })
      .filter(Boolean)
      .join("");

    checklistBodyHtml = `<div class="glance-routine-stack">${routineGroupsHtml}</div>`;
  }

  const checkinWidgetHtml = buildDailyCheckinWidgetHtml(
    glanceTodaySnapshot.checkin,
    todayIso,
    todayIso,
    isUnrestricted,
    true
  );

  todayGlancePanel.innerHTML = `
    <div class="glance-card">
      <div class="glance-header">
        <div>
          <h2 class="glance-title">Today at a Glance</h2>
          <div class="glance-date">${escapeHtml(formatSelectedDateHeading(todayIso))}</div>
        </div>
        <button type="button" class="btn-secondary btn-compact" data-glance-action="open-today">
          Full Day
        </button>
      </div>

      <div class="glance-metrics-grid" aria-label="Today summary metrics">
        <div class="glance-metric-tile">
          <span class="glance-metric-label">Today</span>
          <strong id="glance-today-ratio" class="glance-metric-value">${doneCount}/${dueCount}</strong>
          <span id="glance-today-pct" class="glance-metric-sub">${formatPercentValue(todayPercent)}</span>
        </div>
        <div class="glance-metric-tile">
          <span class="glance-metric-label">Streak</span>
          <strong class="glance-metric-value">${escapeHtml(streakText)}</strong>
          <span class="glance-metric-sub">Best ${longestStreak}d</span>
        </div>
        <div class="glance-metric-tile">
          <span class="glance-metric-label">${escapeHtml(shortMonthName)} Rate</span>
          <strong class="glance-metric-value">${formatPercentValue(monthRate)}</strong>
          <span class="glance-metric-sub">Monthly</span>
        </div>
      </div>

      ${checkinWidgetHtml}

      <div class="glance-section">
        <div class="glance-section-header">
          <span class="glance-section-title">Quick Today Checklist</span>
          <span class="glance-section-meta">
            <span class="freeze-quota-pill">Freezes: ${skipsRemaining}/${skipsLimit}</span>
            <span class="glance-section-count">${doneCount}/${dueCount}</span>
          </span>
        </div>
        ${checklistBodyHtml}
      </div>
    </div>
  `;
}

async function syncBrowserTimezoneSilently() {
  if (!appState.currentUser) {
    return;
  }
  const detectedTimezone = detectBrowserTimezone();
  if (!detectedTimezone || detectedTimezone === appState.currentUser.timezone) {
    return;
  }
  try {
    const updatedUser = await api.updatePreferences({ timezone: detectedTimezone });
    appState.currentUser = updatedUser;
  } catch {
    // Keep saved server timezone if browser reports a non-standard timezone identifier.
  }
}

function showUnauthenticatedScreen() {
  appState.currentUser = null;
  activeDaySnapshot = null;
  activeWeekSnapshot = null;
  activeInsightsSnapshot = null;
  glanceTodaySnapshot = null;
  glanceCurrentMonthSnapshot = null;
  inFlightMatrixCells.clear();
  adminConsoleUsers = [];
  confirmDeleteUserId = null;
  focusTimer.close();
  closeHabitModal();
  closeAccountModal();
  syncNavigationChrome();

  renderAuthView(
    appRoot,
    {
      activeTab: appState.authTab,
      isSubmitting: isAuthSubmitting,
    },
    {
      onSwitchTab(nextTab) {
        appState.authTab = nextTab;
        showUnauthenticatedScreen();
      },
      async onLogin(credentials) {
        isAuthSubmitting = true;
        showUnauthenticatedScreen();
        try {
          const authResponse = await api.login(credentials);
          await completeSignIn(authResponse, `Welcome back, ${authResponse.user.name}.`);
        } catch (error) {
          showToast(error.message || "Sign in failed.", true);
          isAuthSubmitting = false;
          showUnauthenticatedScreen();
        }
      },
      async onRegister(registrationPayload) {
        isAuthSubmitting = true;
        showUnauthenticatedScreen();
        try {
          const authResponse = await api.register(registrationPayload);
          await completeSignIn(authResponse, `Account created for ${authResponse.user.name}.`);
        } catch (error) {
          showToast(error.message || "Registration failed.", true);
          isAuthSubmitting = false;
          showUnauthenticatedScreen();
        }
      },
      async onGuestLogin() {
        isAuthSubmitting = true;
        showUnauthenticatedScreen();
        try {
          const authResponse = await api.loginGuest();
          await completeSignIn(authResponse, "Demo Sandbox active. Try any feature freely.");
        } catch (error) {
          showToast(error.message || "Could not start Demo Mode.", true);
          isAuthSubmitting = false;
          showUnauthenticatedScreen();
        }
      },
    }
  );
}

async function completeSignIn(authResponse, welcomeMessage) {
  isAuthSubmitting = false;
  api.clearDemoSandbox();
  setAuthToken(authResponse.access_token);

  if (authResponse.user?.is_demo) {
    const demoProfile = await api.initDemoSandbox();
    appState.currentUser = demoProfile;
    applyThemePreference(demoProfile.theme, { persistToStorage: false });
  } else {
    appState.currentUser = authResponse.user;
    applyThemePreference(authResponse.user.theme, { persistToStorage: true });
  }

  await syncBrowserTimezoneSilently();
  appState.currentView = "year";
  appState.daySubMode = "checklist";
  appState.selectedCategoryFilter = ALL_CATEGORIES_FILTER;
  appState.expandedHabitIds.clear();
  syncNavigationChrome();
  if (welcomeMessage) {
    showToast(welcomeMessage);
  }
  await refreshActiveView();
}

function performLogout(feedbackMessage = "Signed out.", nextAuthTab = "login") {
  const wasDemoSession = Boolean(appState.currentUser?.is_demo);
  clearAuthToken();
  if (wasDemoSession) {
    applyThemePreference(getCachedThemePreference(), { persistToStorage: false });
  }
  appState.authTab = nextAuthTab;
  showUnauthenticatedScreen();
  if (feedbackMessage) {
    showToast(feedbackMessage);
  }
}

async function refreshActiveView() {
  if (!appState.currentUser) {
    showUnauthenticatedScreen();
    return;
  }

  syncNavigationChrome();
  focusTimer.refreshViewContext();

  try {
    const todayIso = getTodayIsoDate();
    const parsedToday = parseLocalIsoDate(todayIso);
    const todayYear = parsedToday.getFullYear();
    const todayMonth = parsedToday.getMonth() + 1;

    if (appState.currentView === "year") {
      const [yearData, todayData, currentMonthData] = await Promise.all([
        api.getYearCalendar(appState.selectedYear),
        api.getDayCalendar(todayIso),
        api.getMonthCalendar(todayYear, todayMonth),
      ]);

      glanceTodaySnapshot = todayData;
      glanceCurrentMonthSnapshot = currentMonthData;
      updateActiveHabitsCountBadge(yearData.active_habits_count);

      renderYearView(appRoot, yearData, {
        onChangeYear(nextYear) {
          appState.selectedYear = nextYear;
          refreshActiveView();
        },
        onSelectMonth(monthNumber) {
          appState.selectedMonth = monthNumber;
          appState.currentView = "month";
          refreshActiveView();
        },
        onOpenModal(sectionKey) {
          openHabitModal(sectionKey);
        },
      });
      renderTodayGlancePanel();
      return;
    }

    if (appState.currentView === "insights") {
      const insightsData = await api.getInsights(
        appState.selectedYear,
        appState.selectedMonth
      );
      activeInsightsSnapshot = insightsData;

      const renderCurrentInsights = () => {
        renderInsightsView(
          appRoot,
          activeInsightsSnapshot,
          { selectedHabitId: appState.selectedInsightsHabitId },
          {
            onStepMonth(monthDelta) {
              const steppedDate = new Date(
                appState.selectedYear,
                appState.selectedMonth - 1 + monthDelta,
                1
              );
              appState.selectedYear = steppedDate.getFullYear();
              appState.selectedMonth = steppedDate.getMonth() + 1;
              refreshActiveView();
            },
            onSelectHabit(nextHabitId) {
              appState.selectedInsightsHabitId = nextHabitId;
              renderCurrentInsights();
            },
            onOpenHabitsModal() {
              openHabitModal("manage");
            },
          }
        );
      };

      renderCurrentInsights();
      return;
    }

    if (appState.currentView === "month") {
      const isViewingCurrentCalendarMonth =
        appState.selectedYear === todayYear && appState.selectedMonth === todayMonth;

      const [monthData, todayData, currentMonthData] = await Promise.all([
        api.getMonthCalendar(appState.selectedYear, appState.selectedMonth),
        api.getDayCalendar(todayIso),
        isViewingCurrentCalendarMonth
          ? Promise.resolve(null)
          : api.getMonthCalendar(todayYear, todayMonth),
      ]);

      glanceTodaySnapshot = todayData;
      glanceCurrentMonthSnapshot = isViewingCurrentCalendarMonth
        ? monthData
        : currentMonthData;
      updateActiveHabitsCountBadge(monthData.active_habits_count);

      renderMonthView(appRoot, monthData, {
        onBackToYear() {
          appState.currentView = "year";
          refreshActiveView();
        },
        onStepMonth(monthDelta) {
          const steppedDate = new Date(
            appState.selectedYear,
            appState.selectedMonth - 1 + monthDelta,
            1
          );
          appState.selectedYear = steppedDate.getFullYear();
          appState.selectedMonth = steppedDate.getMonth() + 1;
          refreshActiveView();
        },
        onSelectDate(isoDate) {
          const parsed = parseLocalIsoDate(isoDate);
          appState.selectedDate = isoDate;
          appState.selectedYear = parsed.getFullYear();
          appState.selectedMonth = parsed.getMonth() + 1;
          appState.expandedHabitIds.clear();
          appState.currentView = "day";
          appState.daySubMode = "checklist";
          refreshActiveView();
        },
        onOpenModal(sectionKey) {
          openHabitModal(sectionKey);
        },
      });
      renderTodayGlancePanel();
      return;
    }

    if (appState.currentView === "insights") {
      const insightsData = await api.getInsights(
        appState.selectedYear,
        appState.selectedMonth
      );
      activeInsightsSnapshot = insightsData;

      const renderCurrentInsights = () => {
        renderInsightsView(
          appRoot,
          activeInsightsSnapshot,
          { selectedHabitId: appState.selectedInsightsHabitId },
          {
            onStepMonth(monthDelta) {
              const steppedDate = new Date(
                appState.selectedYear,
                appState.selectedMonth - 1 + monthDelta,
                1
              );
              appState.selectedYear = steppedDate.getFullYear();
              appState.selectedMonth = steppedDate.getMonth() + 1;
              refreshActiveView();
            },
            onSelectHabit(nextHabitId) {
              appState.selectedInsightsHabitId = nextHabitId;
              renderCurrentInsights();
            },
            onOpenHabitsModal() {
              openHabitModal("manage");
            },
          }
        );
      };

      renderCurrentInsights();
      return;
    }

    const isWeeklyMode = appState.daySubMode === "weekly";
    const [dayData, weekData] = await Promise.all([
      isWeeklyMode ? Promise.resolve(null) : api.getDayCalendar(appState.selectedDate),
      isWeeklyMode ? api.getWeekCalendar(appState.selectedDate) : Promise.resolve(null),
    ]);

    activeDaySnapshot = dayData;
    if (weekData) {
      recomputeWeekAnalytics(weekData);
      updateActiveHabitsCountBadge(weekData.habits.length);
    } else if (dayData && dayData.is_today) {
      const activeCount = dayData.habits.filter(
        (item) => item.is_active && !item.is_archived
      ).length;
      updateActiveHabitsCountBadge(activeCount);
    }
    activeWeekSnapshot = weekData;

    const resolveActiveFocusForDate = () => {
      const session = focusTimer.getActiveHabitSession();
      if (!session || session.targetDateIso !== appState.selectedDate) {
        return null;
      }
      return session.habitId;
    };

    const buildCurrentDayViewContext = () => ({
      selectedDate: appState.selectedDate,
      subMode: appState.daySubMode,
      dayData: activeDaySnapshot,
      weekData: activeWeekSnapshot,
      expandedHabitIds: appState.expandedHabitIds,
      isRestDayGroupOpen: appState.isRestDayGroupOpen,
      selectedCategoryFilter: appState.selectedCategoryFilter,
      activeFocusHabitId: resolveActiveFocusForDate(),
      isAdmin: Boolean(appState.currentUser?.is_admin),
      isDemo: Boolean(appState.currentUser?.is_demo),
    });

    const dayViewHandlers = {
      onBackToMonth() {
        const parsed = parseLocalIsoDate(appState.selectedDate);
        appState.selectedYear = parsed.getFullYear();
        appState.selectedMonth = parsed.getMonth() + 1;
        appState.currentView = "month";
        refreshActiveView();
      },
      onSelectCategoryFilter(nextFilterKey) {
        appState.selectedCategoryFilter = nextFilterKey || ALL_CATEGORIES_FILTER;
        const previousScrollLeft =
          appRoot.querySelector(".weekly-analytics-scroll")?.scrollLeft || 0;
        renderDayView(appRoot, buildCurrentDayViewContext(), dayViewHandlers);
        const nextScrollEl = appRoot.querySelector(".weekly-analytics-scroll");
        if (nextScrollEl && previousScrollLeft > 0) {
          nextScrollEl.scrollLeft = previousScrollLeft;
        }
      },
      onStartFocusTimer(habitId, habitName, targetDateIso) {
        focusTimer.openForHabit({
          habitId,
          habitName,
          targetDateIso,
        });
        syncFocusTimerButtonHighlights();
      },
      onSelectDate(nextIsoDate) {
        const parsed = parseLocalIsoDate(nextIsoDate);
        appState.selectedDate = nextIsoDate;
        appState.selectedYear = parsed.getFullYear();
        appState.selectedMonth = parsed.getMonth() + 1;
        appState.expandedHabitIds.clear();
        focusTimer.refreshViewContext();

        if (
          appState.daySubMode === "weekly" &&
          activeWeekSnapshot &&
          Array.isArray(activeWeekSnapshot.week_dates) &&
          activeWeekSnapshot.week_dates.includes(nextIsoDate)
        ) {
          const previousScrollLeft =
            appRoot.querySelector(".weekly-analytics-scroll")?.scrollLeft || 0;
          renderDayView(appRoot, buildCurrentDayViewContext(), dayViewHandlers);
          const nextScrollEl = appRoot.querySelector(".weekly-analytics-scroll");
          if (nextScrollEl && previousScrollLeft > 0) {
            nextScrollEl.scrollLeft = previousScrollLeft;
          }
          return;
        }

        refreshActiveView();
      },
      onToggleRestGroup(isOpen) {
        appState.isRestDayGroupOpen = isOpen;
      },
      onToggleDailyCheckbox: handleOptimisticDailyToggle,
      onStepHabitCounter: handleStepHabitCounter,
      onToggleSkipHabit: handleToggleSkipHabit,
      onSelectCheckinScore: handleSelectCheckinScore,
      onToggleDetailsDrawer(habitId) {
        if (appState.expandedHabitIds.has(habitId)) {
          appState.expandedHabitIds.delete(habitId);
        } else {
          appState.expandedHabitIds.add(habitId);
        }
        if (activeDaySnapshot) {
          renderDayView(appRoot, buildCurrentDayViewContext(), dayViewHandlers);
        } else {
          refreshActiveView();
        }
      },
      onSaveLogDetails: handleSaveLogDetails,
      onToggleMatrixCell: handleToggleMatrixCell,
      onOpenModal(sectionKey) {
        openHabitModal(sectionKey);
      },
    };

    renderDayView(appRoot, buildCurrentDayViewContext(), dayViewHandlers);
  } catch (error) {
    if (appState.currentUser) {
      showToast(error.message || "Failed to load calendar data.", true);
    }
  }
}

function computeOptimisticScheduledTally(habitsList) {
  let completedCount = 0;
  let totalCount = 0;
  for (const item of habitsList) {
    const isActuallyCompleted = Boolean(item.completed) && !item.is_skipped;
    const isDueOrCompleted = item.is_scheduled !== false || isActuallyCompleted;
    if (isDueOrCompleted) {
      totalCount += 1;
      if (isActuallyCompleted) {
        completedCount += 1;
      }
    }
  }
  return { completedCount, totalCount };
}

async function handleOptimisticDailyToggle(habitId, isCompleted, checkboxElement) {
  if (!activeDaySnapshot) {
    return;
  }
  const targetHabit = activeDaySnapshot.habits.find((item) => item.habit_id === habitId);
  if (!targetHabit) {
    return;
  }

  const targetVal = Math.max(1, Number(targetHabit.target_value) || 1);
  const previousCompleted = Boolean(targetHabit.completed);
  const previousSkipped = Boolean(targetHabit.is_skipped);
  const previousProgress = Number(targetHabit.progress_value) || 0;

  targetHabit.completed = isCompleted;
  targetHabit.is_skipped = false;
  targetHabit.progress_value = isCompleted ? Math.max(targetVal, previousProgress) : 0;

  const rowElement = checkboxElement.closest("[data-habit-row]");
  if (rowElement) {
    rowElement.classList.toggle("is-completed", isCompleted);
    rowElement.classList.remove("is-skipped");
    const focusBtn = rowElement.querySelector(".row-focus-btn");
    if (focusBtn) {
      focusBtn.hidden = isCompleted;
    }
  }

  focusTimer.syncHabitCompletionState(habitId, appState.selectedDate, isCompleted);

  const { completedCount, totalCount } = computeOptimisticScheduledTally(
    activeDaySnapshot.habits
  );
  activeDaySnapshot.completed_count = completedCount;
  activeDaySnapshot.total_count = totalCount;
  activeDaySnapshot.daily_progress_percent =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 1000) / 10 : 0;

  updateOptimisticDailyBar(completedCount, totalCount);

  try {
    const upsertPayload = {
      habit_id: habitId,
      log_date: appState.selectedDate,
      completed: isCompleted,
      is_skipped: false,
    };
    if (targetVal > 1) {
      upsertPayload.progress_value = targetHabit.progress_value;
    }
    const upsertResult = await api.upsertLog(upsertPayload);

    activeDaySnapshot.completed_count = upsertResult.completed_count;
    activeDaySnapshot.total_count = upsertResult.total_count;
    activeDaySnapshot.daily_progress_percent = upsertResult.daily_progress_percent;
    updateOptimisticDailyBar(upsertResult.completed_count, upsertResult.total_count);

    const hasFocusedInput = Boolean(
      document.activeElement?.closest(".habit-details-drawer")
    );
    if (!hasFocusedInput && appState.currentView === "day" && appState.daySubMode === "checklist") {
      await refreshActiveView();
    }
  } catch (error) {
    if (!appState.currentUser) {
      return;
    }
    targetHabit.completed = previousCompleted;
    targetHabit.is_skipped = previousSkipped;
    targetHabit.progress_value = previousProgress;
    checkboxElement.checked = previousCompleted;
    if (rowElement) {
      rowElement.classList.toggle("is-completed", previousCompleted);
      rowElement.classList.toggle("is-skipped", previousSkipped);
      const focusBtn = rowElement.querySelector(".row-focus-btn");
      if (focusBtn) {
        focusBtn.hidden = previousCompleted || previousSkipped;
      }
    }
    focusTimer.syncHabitCompletionState(habitId, appState.selectedDate, previousCompleted);
    const revertedTally = computeOptimisticScheduledTally(activeDaySnapshot.habits);
    updateOptimisticDailyBar(revertedTally.completedCount, revertedTally.totalCount);
    showToast(error.message || "Could not update habit log.", true);
  }
}

async function handleStepHabitCounter(habitId, delta) {
  if (!activeDaySnapshot) {
    return;
  }
  const targetHabit = activeDaySnapshot.habits.find((item) => item.habit_id === habitId);
  if (!targetHabit) {
    return;
  }
  const targetVal = Math.max(1, Number(targetHabit.target_value) || 1);
  const currentProgress = targetHabit.is_skipped
    ? 0
    : Math.max(0, Number(targetHabit.progress_value) || (targetHabit.completed ? targetVal : 0));
  const nextProgress = Math.max(0, currentProgress + Number(delta));
  const nextCompleted = nextProgress >= targetVal;

  try {
    await api.upsertLog({
      habit_id: habitId,
      log_date: appState.selectedDate,
      progress_value: nextProgress,
      is_skipped: false,
    });
    focusTimer.syncHabitCompletionState(habitId, appState.selectedDate, nextCompleted);
    await refreshActiveView();
  } catch (error) {
    if (appState.currentUser) {
      showToast(error.message || "Could not update habit counter.", true);
    }
  }
}

async function handleToggleSkipHabit(habitId, shouldSkip) {
  if (!activeDaySnapshot) {
    return;
  }
  try {
    await api.upsertLog({
      habit_id: habitId,
      log_date: appState.selectedDate,
      is_skipped: shouldSkip,
      ...(shouldSkip ? { completed: false, progress_value: 0 } : {}),
    });
    if (shouldSkip) {
      focusTimer.syncHabitCompletionState(habitId, appState.selectedDate, false);
    }
    showToast(
      shouldSkip
        ? "Excused skip applied (streak preserved)."
        : "Excused skip cleared."
    );
    await refreshActiveView();
  } catch (error) {
    if (appState.currentUser) {
      showToast(error.message || "Could not update excused skip.", true);
    }
  }
}

async function handleSelectCheckinScore(targetDateIso, fieldName, clickedScore) {
  if (!appState.currentUser || (fieldName !== "mood" && fieldName !== "energy")) {
    return;
  }
  const todayIso = glanceTodaySnapshot?.date || getTodayIsoDate();
  const isDayMatch = Boolean(activeDaySnapshot && activeDaySnapshot.date === targetDateIso);
  const isGlanceMatch = Boolean(glanceTodaySnapshot && todayIso === targetDateIso);

  const sourceCheckin = isDayMatch
    ? activeDaySnapshot.checkin
    : isGlanceMatch
    ? glanceTodaySnapshot.checkin
    : null;
  const previousDayCheckin = isDayMatch && activeDaySnapshot.checkin
    ? { ...activeDaySnapshot.checkin }
    : null;
  const previousGlanceCheckin = isGlanceMatch && glanceTodaySnapshot.checkin
    ? { ...glanceTodaySnapshot.checkin }
    : null;

  const currentVal = Number(sourceCheckin?.[fieldName]) || null;
  const nextVal = currentVal === clickedScore ? null : clickedScore;

  const optimisticCheckin = {
    checkin_date: targetDateIso,
    mood: sourceCheckin?.mood ?? null,
    energy: sourceCheckin?.energy ?? null,
    [fieldName]: nextVal,
  };

  if (isDayMatch) {
    activeDaySnapshot.checkin = optimisticCheckin;
  }
  if (isGlanceMatch) {
    glanceTodaySnapshot.checkin = optimisticCheckin;
    renderTodayGlancePanel();
  }

  try {
    const savedCheckin = await api.upsertCheckin(targetDateIso, {
      [fieldName]: nextVal,
    });
    if (isDayMatch && activeDaySnapshot) {
      activeDaySnapshot.checkin = savedCheckin;
    }
    if (isGlanceMatch && glanceTodaySnapshot) {
      glanceTodaySnapshot.checkin = savedCheckin;
      renderTodayGlancePanel();
    }
    if (appState.currentView === "day" && appState.daySubMode === "checklist") {
      await refreshActiveView();
    }
  } catch (error) {
    if (isDayMatch && activeDaySnapshot) {
      activeDaySnapshot.checkin = previousDayCheckin;
    }
    if (isGlanceMatch && glanceTodaySnapshot) {
      glanceTodaySnapshot.checkin = previousGlanceCheckin;
      renderTodayGlancePanel();
    }
    if (appState.currentUser) {
      showToast(error.message || "Could not save daily check-in.", true);
    }
  }
}

async function handleGlanceTodayToggle(habitId, isCompleted, checkboxElement) {
  if (!glanceTodaySnapshot) {
    return;
  }
  const todayIso = glanceTodaySnapshot.date || getTodayIsoDate();
  const targetHabit = glanceTodaySnapshot.habits.find(
    (item) => item.habit_id === habitId
  );
  if (!targetHabit) {
    return;
  }

  const targetVal = Math.max(1, Number(targetHabit.target_value) || 1);
  const previousCompleted = Boolean(targetHabit.completed);
  const previousSkipped = Boolean(targetHabit.is_skipped);
  const previousProgress = Number(targetHabit.progress_value) || 0;

  targetHabit.completed = isCompleted;
  targetHabit.is_skipped = false;
  targetHabit.progress_value = isCompleted ? Math.max(targetVal, previousProgress) : 0;

  const { completedCount, totalCount } = computeOptimisticScheduledTally(
    glanceTodaySnapshot.habits
  );
  glanceTodaySnapshot.completed_count = completedCount;
  glanceTodaySnapshot.total_count = totalCount;
  glanceTodaySnapshot.daily_progress_percent =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 1000) / 10 : 0;

  renderTodayGlancePanel();
  focusTimer.syncHabitCompletionState(habitId, todayIso, isCompleted);

  try {
    const upsertPayload = {
      habit_id: habitId,
      log_date: todayIso,
      completed: isCompleted,
      is_skipped: false,
    };
    if (targetVal > 1) {
      upsertPayload.progress_value = targetHabit.progress_value;
    }
    await api.upsertLog(upsertPayload);
    await refreshActiveView();
  } catch (error) {
    if (!appState.currentUser) {
      return;
    }
    targetHabit.completed = previousCompleted;
    targetHabit.is_skipped = previousSkipped;
    targetHabit.progress_value = previousProgress;
    if (checkboxElement) {
      checkboxElement.checked = previousCompleted;
    }
    const reverted = computeOptimisticScheduledTally(glanceTodaySnapshot.habits);
    glanceTodaySnapshot.completed_count = reverted.completedCount;
    glanceTodaySnapshot.total_count = reverted.totalCount;
    glanceTodaySnapshot.daily_progress_percent =
      reverted.totalCount > 0
        ? Math.round((reverted.completedCount / reverted.totalCount) * 1000) / 10
        : 0;
    renderTodayGlancePanel();
    focusTimer.syncHabitCompletionState(habitId, todayIso, previousCompleted);
    showToast(error.message || "Could not update today's habit.", true);
  }
}

async function handleGlanceStepCounter(habitId, delta) {
  if (!glanceTodaySnapshot) {
    return;
  }
  const todayIso = glanceTodaySnapshot.date || getTodayIsoDate();
  const targetHabit = glanceTodaySnapshot.habits.find(
    (item) => item.habit_id === habitId
  );
  if (!targetHabit) {
    return;
  }

  const targetVal = Math.max(1, Number(targetHabit.target_value) || 1);
  const currentProgress = targetHabit.is_skipped
    ? 0
    : Math.max(0, Number(targetHabit.progress_value) || (targetHabit.completed ? targetVal : 0));
  const nextProgress = Math.max(0, currentProgress + Number(delta));
  const nextCompleted = nextProgress >= targetVal;

  try {
    await api.upsertLog({
      habit_id: habitId,
      log_date: todayIso,
      progress_value: nextProgress,
      is_skipped: false,
    });
    focusTimer.syncHabitCompletionState(habitId, todayIso, nextCompleted);
    await refreshActiveView();
  } catch (error) {
    if (appState.currentUser) {
      showToast(error.message || "Could not update habit counter.", true);
    }
  }
}

async function handleGlanceToggleSkip(habitId, shouldSkip) {
  if (!glanceTodaySnapshot) {
    return;
  }
  const todayIso = glanceTodaySnapshot.date || getTodayIsoDate();
  try {
    await api.upsertLog({
      habit_id: habitId,
      log_date: todayIso,
      is_skipped: shouldSkip,
      ...(shouldSkip ? { completed: false, progress_value: 0 } : {}),
    });
    if (shouldSkip) {
      focusTimer.syncHabitCompletionState(habitId, todayIso, false);
    }
    showToast(
      shouldSkip
        ? "Excused skip applied (streak preserved)."
        : "Excused skip cleared."
    );
    await refreshActiveView();
  } catch (error) {
    if (appState.currentUser) {
      showToast(error.message || "Could not update excused skip.", true);
    }
  }
}

async function handleSaveLogDetails(habitId, noteText, docLinkText) {
  try {
    await api.upsertLog({
      habit_id: habitId,
      log_date: appState.selectedDate,
      note: noteText || null,
      doc_link: docLinkText || null,
    });
    appState.expandedHabitIds.delete(habitId);
    showToast("Details saved.");
    await refreshActiveView();
  } catch (error) {
    if (appState.currentUser) {
      showToast(error.message || "Could not save details.", true);
    }
  }
}

async function handleToggleMatrixCell(habitId, dateIso, shouldComplete) {
  const cellKey = `${habitId}:${dateIso}`;
  if (inFlightMatrixCells.has(cellKey)) {
    return;
  }

  if (
    !activeWeekSnapshot ||
    !Array.isArray(activeWeekSnapshot.week_dates) ||
    !Array.isArray(activeWeekSnapshot.habits)
  ) {
    try {
      await api.upsertLog({
        habit_id: habitId,
        log_date: dateIso,
        completed: shouldComplete,
        is_skipped: false,
      });
      await refreshActiveView();
    } catch (error) {
      if (appState.currentUser) {
        showToast(error.message || "Could not update weekly entry.", true);
      }
    }
    return;
  }

  const dayIndex = activeWeekSnapshot.week_dates.indexOf(dateIso);
  const habitRow = activeWeekSnapshot.habits.find((item) => item.habit_id === habitId);
  if (dayIndex < 0 || !habitRow) {
    return;
  }

  const targetVal = Math.max(1, Number(habitRow.target_value) || 1);
  if (!Array.isArray(habitRow.day_progress_values) || habitRow.day_progress_values.length !== 7) {
    habitRow.day_progress_values = habitRow.days.map((done) => (done ? targetVal : 0));
  }
  if (!Array.isArray(habitRow.day_skipped_flags) || habitRow.day_skipped_flags.length !== 7) {
    habitRow.day_skipped_flags = [false, false, false, false, false, false, false];
  }

  const previousCompleted = Boolean(habitRow.days[dayIndex]);
  const previousSkipped = Boolean(habitRow.day_skipped_flags[dayIndex]);
  const previousProgress = Number(habitRow.day_progress_values[dayIndex]) || 0;
  const nextProgress = shouldComplete ? Math.max(targetVal, previousProgress) : 0;

  habitRow.days[dayIndex] = shouldComplete;
  habitRow.day_skipped_flags[dayIndex] = false;
  habitRow.day_progress_values[dayIndex] = nextProgress;
  recomputeWeekAnalytics(activeWeekSnapshot);
  patchWeeklyAnalyticsDom(appRoot, activeWeekSnapshot, appState.selectedDate);
  focusTimer.syncHabitCompletionState(habitId, dateIso, shouldComplete);

  inFlightMatrixCells.add(cellKey);
  try {
    const upsertPayload = {
      habit_id: habitId,
      log_date: dateIso,
      completed: shouldComplete,
      is_skipped: false,
    };
    if (targetVal > 1) {
      upsertPayload.progress_value = nextProgress;
    }
    await api.upsertLog(upsertPayload);
  } catch (error) {
    habitRow.days[dayIndex] = previousCompleted;
    habitRow.day_skipped_flags[dayIndex] = previousSkipped;
    habitRow.day_progress_values[dayIndex] = previousProgress;
    recomputeWeekAnalytics(activeWeekSnapshot);
    if (appState.currentUser && appState.currentView === "day" && appState.daySubMode === "weekly") {
      patchWeeklyAnalyticsDom(appRoot, activeWeekSnapshot, appState.selectedDate);
    }
    if (appState.currentUser) {
      showToast(error.message || "Could not update weekly entry.", true);
    }
  } finally {
    inFlightMatrixCells.delete(cellKey);
  }
}

function buildScheduleSelectorHtml(selectedDays, scopeKey) {
  const selectedSet = new Set(selectedDays);
  const joinedCurrent = [...selectedSet].sort((a, b) => a - b).join(",");

  const presetChipsHtml = SCHEDULE_PRESETS.map((preset) => {
    const presetJoined = preset.days.join(",");
    const isPresetActive = joinedCurrent === presetJoined;
    return `
      <button
        type="button"
        class="schedule-preset-chip ${isPresetActive ? "is-active" : ""}"
        data-modal-action="schedule-preset"
        data-scope="${scopeKey}"
        data-days="${presetJoined}"
      >
        ${escapeHtml(preset.label)}
      </button>
    `;
  }).join("");

  const dayPillsHtml = SCHEDULE_WEEKDAYS.map(({ day, label }) => {
    const isDaySelected = selectedSet.has(day);
    return `
      <button
        type="button"
        class="schedule-day-pill ${isDaySelected ? "is-selected" : ""}"
        data-modal-action="toggle-schedule-day"
        data-scope="${scopeKey}"
        data-day="${day}"
        aria-pressed="${isDaySelected}"
      >
        ${label}
      </button>
    `;
  }).join("");

  return `
    <div class="schedule-picker" data-schedule-scope="${scopeKey}">
      <div class="schedule-picker-header">
        <span class="field-label schedule-label">Schedule</span>
        <div class="schedule-presets-row">${presetChipsHtml}</div>
      </div>
      <div class="schedule-days-row" role="group" aria-label="Scheduled weekdays">
        ${dayPillsHtml}
      </div>
    </div>
  `;
}

function syncSchedulePickerDom(scopeKey, updatedDays) {
  const pickerContainer = modalBody?.querySelector(`[data-schedule-scope="${scopeKey}"]`);
  if (!pickerContainer) {
    return;
  }
  const selectedSet = new Set(updatedDays);
  const joinedCurrent = [...selectedSet].sort((a, b) => a - b).join(",");

  pickerContainer.querySelectorAll('[data-modal-action="toggle-schedule-day"]').forEach((pillBtn) => {
    const dayNum = Number(pillBtn.dataset.day);
    const isSelected = selectedSet.has(dayNum);
    pillBtn.classList.toggle("is-selected", isSelected);
    pillBtn.setAttribute("aria-pressed", String(isSelected));
  });

  pickerContainer.querySelectorAll('[data-modal-action="schedule-preset"]').forEach((chipBtn) => {
    const isMatch = chipBtn.dataset.days === joinedCurrent;
    chipBtn.classList.toggle("is-active", isMatch);
  });
}

function buildRoutineAndGoalFieldsHtml(
  scopeKey,
  selectedRoutine,
  selectedHabitType,
  targetValue,
  targetUnit
) {
  const isCounterMode = selectedHabitType === "counter";
  const safeTargetVal = Math.max(2, Number(targetValue) || 8);

  const routinePillsHtml = ROUTINE_GROUPS.map((group) => {
    const isSelected = group.key === selectedRoutine;
    return `
      <button
        type="button"
        class="routine-option-pill ${isSelected ? "is-selected" : ""}"
        data-modal-action="select-routine-group"
        data-scope="${scopeKey}"
        data-routine="${group.key}"
        aria-pressed="${isSelected}"
      >
        ${escapeHtml(group.label)}
      </button>
    `;
  }).join("");

  return `
    <div class="habit-meta-config" data-meta-scope="${scopeKey}">
      <div class="habit-config-split">
        <div class="habit-config-block">
          <span class="field-label">Routine Group</span>
          <div class="routine-options-row" role="group" aria-label="Routine time of day">
            ${routinePillsHtml}
          </div>
        </div>
        <div class="habit-config-block">
          <span class="field-label">Tracking Type</span>
          <div class="habit-type-toggle" role="group" aria-label="Habit tracking type">
            <button
              type="button"
              class="habit-type-btn ${!isCounterMode ? "is-selected" : ""}"
              data-modal-action="select-habit-type"
              data-scope="${scopeKey}"
              data-habit-type="checkbox"
              aria-pressed="${!isCounterMode}"
            >
              Checkbox
            </button>
            <button
              type="button"
              class="habit-type-btn ${isCounterMode ? "is-selected" : ""}"
              data-modal-action="select-habit-type"
              data-scope="${scopeKey}"
              data-habit-type="counter"
              aria-pressed="${isCounterMode}"
            >
              Counter
            </button>
          </div>
        </div>
      </div>

      <div
        class="counter-config-row"
        data-counter-fields="${scopeKey}"
        ${isCounterMode ? "" : "hidden"}
      >
        <div>
          <label class="field-label" for="counter-target-${scopeKey}">Daily Target (2&ndash;999)</label>
          <input
            id="counter-target-${scopeKey}"
            type="number"
            name="target_value"
            class="text-input"
            min="2"
            max="999"
            step="1"
            value="${safeTargetVal}"
            ${isCounterMode ? "required" : "disabled"}
          >
        </div>
        <div>
          <label class="field-label" for="counter-unit-${scopeKey}">Unit (optional)</label>
          <input
            id="counter-unit-${scopeKey}"
            type="text"
            name="target_unit"
            class="text-input"
            maxlength="32"
            placeholder="e.g. glasses, pages, mins"
            value="${escapeHtml(targetUnit || "")}"
            ${isCounterMode ? "" : "disabled"}
          >
        </div>
      </div>
    </div>
  `;
}

function syncRoutinePickerDom(scopeKey, routineKey) {
  const container = modalBody?.querySelector(`[data-meta-scope="${scopeKey}"]`);
  if (!container) {
    return;
  }
  container
    .querySelectorAll('[data-modal-action="select-routine-group"]')
    .forEach((btn) => {
      const isSelected = btn.dataset.routine === routineKey;
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });
}

function syncHabitTypePickerDom(scopeKey, habitType) {
  const container = modalBody?.querySelector(`[data-meta-scope="${scopeKey}"]`);
  if (!container) {
    return;
  }
  const isCounterMode = habitType === "counter";
  container
    .querySelectorAll('[data-modal-action="select-habit-type"]')
    .forEach((btn) => {
      const isSelected = btn.dataset.habitType === habitType;
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });

  const counterRow = container.querySelector(`[data-counter-fields="${scopeKey}"]`);
  if (counterRow) {
    counterRow.hidden = !isCounterMode;
    const targetInput = counterRow.querySelector('input[name="target_value"]');
    const unitInput = counterRow.querySelector('input[name="target_unit"]');
    if (targetInput) {
      targetInput.disabled = !isCounterMode;
      targetInput.required = isCounterMode;
    }
    if (unitInput) {
      unitInput.disabled = !isCounterMode;
    }
  }
}

function buildModalContentHtml(allHabits) {
  const activeHabits = allHabits.filter((habit) => !habit.is_archived && habit.is_active);
  const archivedHabits = allHabits.filter((habit) => habit.is_archived || !habit.is_active);

  const activeByRoutine = new Map();
  for (const habit of activeHabits) {
    const routineKey = habit.routine_group || "anytime";
    if (!activeByRoutine.has(routineKey)) {
      activeByRoutine.set(routineKey, []);
    }
    activeByRoutine.get(routineKey).push(habit);
  }

  const presetsHtml = PRESET_CATALOG.map(
    (preset) => `
      <div class="preset-card">
        <div class="preset-info">
          <div class="preset-name">${escapeHtml(preset.title)}</div>
          <div class="preset-items">${escapeHtml(preset.summary)}</div>
        </div>
        <button
          type="button"
          class="btn-secondary"
          data-modal-action="apply-preset"
          data-preset="${preset.key}"
        >
          Load
        </button>
      </div>
    `
  ).join("");

  const activeListHtml =
    activeHabits.length === 0
      ? `<div class="manage-item"><span class="preset-items">No active habits yet.</span></div>`
      : activeHabits
          .map((habit) => {
            const isEditing = appState.editingHabitId === habit.id;
            if (isEditing) {
              return `
                <div class="manage-item">
                  <form class="manage-edit-stack" data-modal-form="edit-habit" data-habit-id="${habit.id}">
                    <div class="manage-edit-row">
                      <input
                        type="text"
                        name="name"
                        class="text-input"
                        required
                        maxlength="160"
                        value="${escapeHtml(habit.name)}"
                        aria-label="Habit name"
                      >
                      <input
                        type="text"
                        name="category"
                        class="text-input"
                        maxlength="80"
                        placeholder="Category"
                        value="${escapeHtml(habit.category || "")}"
                        aria-label="Category"
                      >
                    </div>
                    ${buildRoutineAndGoalFieldsHtml(
                      "edit",
                      appState.editRoutineGroup,
                      appState.editHabitType,
                      appState.editTargetValue,
                      appState.editTargetUnit
                    )}
                    ${buildScheduleSelectorHtml(appState.editScheduleDays, "edit")}
                    <div class="details-actions">
                      <button type="button" class="btn-secondary" data-modal-action="cancel-edit">Cancel</button>
                      <button type="submit" class="btn-primary">Save Changes</button>
                    </div>
                  </form>
                </div>
              `;
            }

            const routineKey = habit.routine_group || "anytime";
            const routineSiblings = activeByRoutine.get(routineKey) || [habit];
            const indexInRoutine = routineSiblings.findIndex((item) => item.id === habit.id);
            const isFirstInRoutine = indexInRoutine <= 0;
            const isLastInRoutine = indexInRoutine >= routineSiblings.length - 1;

            const routineLabel = formatRoutineGroupLabel(routineKey);
            const routineTag = `<span class="category-tag routine-badge">${escapeHtml(routineLabel)}</span>`;
            const categoryTag = habit.category
              ? `<span class="category-tag">${escapeHtml(habit.category)}</span>`
              : "";
            const targetVal = Math.max(1, Number(habit.target_value) || 1);
            const counterTag =
              targetVal > 1
                ? `<span class="category-tag counter-badge">${targetVal}${habit.target_unit ? ` ${escapeHtml(habit.target_unit)}` : "x"}</span>`
                : "";
            const scheduleTag = `<span class="category-tag">${escapeHtml(
              formatScheduleSummary(habit.schedule_days)
            )}</span>`;

            return `
              <div class="manage-item">
                <div class="habit-title-group">
                  <span class="habit-name">${escapeHtml(habit.name)}</span>
                  ${routineTag}
                  ${counterTag}
                  ${categoryTag}
                  ${scheduleTag}
                </div>
                <div class="habit-actions">
                  <div class="habit-reorder-btns" role="group" aria-label="Reorder ${escapeHtml(habit.name)} within ${escapeHtml(routineLabel)}">
                    <button
                      type="button"
                      class="btn-reorder-arrow"
                      data-modal-action="move-habit"
                      data-habit-id="${habit.id}"
                      data-direction="-1"
                      title="${isFirstInRoutine ? `First in ${escapeHtml(routineLabel)}` : "Move up"}"
                      aria-label="Move ${escapeHtml(habit.name)} up"
                      ${isFirstInRoutine ? "disabled" : ""}
                    >&uarr;</button>
                    <button
                      type="button"
                      class="btn-reorder-arrow"
                      data-modal-action="move-habit"
                      data-habit-id="${habit.id}"
                      data-direction="1"
                      title="${isLastInRoutine ? `Last in ${escapeHtml(routineLabel)}` : "Move down"}"
                      aria-label="Move ${escapeHtml(habit.name)} down"
                      ${isLastInRoutine ? "disabled" : ""}
                    >&darr;</button>
                  </div>
                  <button
                    type="button"
                    class="btn-secondary"
                    data-modal-action="start-edit"
                    data-habit-id="${habit.id}"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    class="btn-secondary"
                    data-modal-action="archive-habit"
                    data-habit-id="${habit.id}"
                  >
                    Archive
                  </button>
                </div>
              </div>
            `;
          })
          .join("");

  const archivedListHtml =
    archivedHabits.length === 0
      ? `<div class="manage-item"><span class="preset-items">No archived habits.</span></div>`
      : archivedHabits
          .map((habit) => {
            const isConfirmingDelete = appState.confirmDeleteHabitId === habit.id;
            const archivedMeta = habit.archived_at
              ? `Archived on ${habit.archived_at}`
              : "Archived";

            const actionControlsHtml = isConfirmingDelete
              ? `
                <div class="habit-actions">
                  <button
                    type="button"
                    class="btn-danger-ghost"
                    data-modal-action="confirm-permanent-delete"
                    data-habit-id="${habit.id}"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    class="btn-secondary"
                    data-modal-action="cancel-permanent-delete"
                  >
                    Cancel
                  </button>
                </div>
              `
              : `
                <div class="habit-actions">
                  <button
                    type="button"
                    class="btn-secondary"
                    data-modal-action="restore-habit"
                    data-habit-id="${habit.id}"
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    class="btn-danger-ghost"
                    data-modal-action="prompt-permanent-delete"
                    data-habit-id="${habit.id}"
                  >
                    Delete Permanently
                  </button>
                </div>
              `;

            return `
              <div class="manage-item">
                <div class="preset-info">
                  <div class="habit-name">${escapeHtml(habit.name)}</div>
                  <div class="preset-items">${escapeHtml(archivedMeta)}</div>
                </div>
                ${actionControlsHtml}
              </div>
            `;
          })
          .join("");

  return `
    <section>
      <h3 class="modal-section-title">Add Custom Habit</h3>
      <form class="add-habit-stack" data-modal-form="create-habit">
        <div class="add-habit-form">
          <input
            id="modal-habit-name-input"
            type="text"
            name="name"
            class="text-input"
            required
            maxlength="160"
            placeholder="Habit name (e.g. Morning Stretch)"
            aria-label="New habit name"
          >
          <input
            type="text"
            name="category"
            class="text-input"
            maxlength="80"
            placeholder="Category (optional)"
            aria-label="New habit category"
          >
          <button type="submit" class="btn-primary">Add Habit</button>
        </div>
        ${buildRoutineAndGoalFieldsHtml(
          "create",
          appState.createRoutineGroup,
          appState.createHabitType,
          appState.createTargetValue,
          appState.createTargetUnit
        )}
        ${buildScheduleSelectorHtml(appState.createScheduleDays, "create")}
      </form>
    </section>

    <section id="modal-presets-section">
      <h3 class="modal-section-title">Starter Presets</h3>
      <div class="presets-list">${presetsHtml}</div>
    </section>

    <section>
      <h3 class="modal-section-title">Active Habits (${activeHabits.length})</h3>
      <div class="manage-list">${activeListHtml}</div>
    </section>

    <section>
      <h3 class="modal-section-title">Archived (${archivedHabits.length})</h3>
      <div class="manage-list">${archivedListHtml}</div>
    </section>
  `;
}

async function renderModalContents(focusSection = "manage") {
  try {
    cachedModalHabits = await api.getHabits(true);
    const activeCount = cachedModalHabits.filter(
      (item) => !item.is_archived && item.is_active
    ).length;
    updateActiveHabitsCountBadge(activeCount);
    modalBody.innerHTML = buildModalContentHtml(cachedModalHabits);

    if (focusSection === "presets") {
      const presetsSection = document.getElementById("modal-presets-section");
      presetsSection?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (focusSection === "add" && appState.editingHabitId === null) {
      const nameInput = document.getElementById("modal-habit-name-input");
      nameInput?.focus();
    }
  } catch (error) {
    if (appState.currentUser) {
      showToast(error.message || "Failed to load habits.", true);
    }
  }
}

async function openHabitModal(focusSection = "manage") {
  if (!appState.currentUser) {
    return;
  }
  closeAccountModal();
  appState.isModalOpen = true;
  appState.editingHabitId = null;
  appState.confirmDeleteHabitId = null;
  appState.createScheduleDays = [0, 1, 2, 3, 4, 5, 6];
  appState.createRoutineGroup = "anytime";
  appState.createHabitType = "checkbox";
  appState.createTargetValue = 8;
  appState.createTargetUnit = "";
  modalBackdrop.hidden = false;
  await renderModalContents(focusSection === "manage" ? "add" : focusSection);
}

function closeHabitModal() {
  appState.isModalOpen = false;
  appState.editingHabitId = null;
  appState.confirmDeleteHabitId = null;
  if (modalBackdrop) {
    modalBackdrop.hidden = true;
  }
}

function formatIsoJoinDate(isoTimestamp) {
  if (!isoTimestamp) {
    return "\u2014";
  }
  const datePart = String(isoTimestamp).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : "\u2014";
}

function buildAdminConsoleSectionHtml(userProfile) {
  if (!userProfile?.is_admin) {
    return "";
  }

  let bodyContentHtml = "";
  if (isLoadingAdminUsers && adminConsoleUsers.length === 0) {
    bodyContentHtml = `<div class="admin-status-note">Loading user directory...</div>`;
  } else if (adminUsersError) {
    bodyContentHtml = `<div class="admin-status-note is-error">${escapeHtml(adminUsersError)}</div>`;
  } else if (adminConsoleUsers.length === 0) {
    bodyContentHtml = `<div class="admin-status-note">No user accounts found.</div>`;
  } else {
    const userRowsHtml = adminConsoleUsers
      .map((userRow) => {
        const isCurrentAdmin = userRow.id === userProfile.id;
        const isConfirming = confirmDeleteUserId === userRow.id;
        let roleBadgeHtml = `<span class="provider-badge">User</span>`;
        if (userRow.is_admin) {
          roleBadgeHtml = `<span class="admin-role-badge">Admin</span>`;
        } else if (userRow.auth_provider === "guest") {
          roleBadgeHtml = `<span class="provider-badge">Guest</span>`;
        }

        let actionCellHtml = "";
        if (isCurrentAdmin) {
          actionCellHtml = `
            <button
              type="button"
              class="btn-danger-ghost is-disabled"
              disabled
              title="Current admin account cannot be deleted"
            >
              Self
            </button>
          `;
        } else if (userRow.is_admin) {
          actionCellHtml = `
            <button
              type="button"
              class="btn-danger-ghost is-disabled"
              disabled
              title="Admin accounts cannot be deleted"
            >
              Protected
            </button>
          `;
        } else if (isConfirming) {
          actionCellHtml = `
            <div class="admin-inline-actions">
              <button
                type="button"
                class="btn-danger-ghost"
                data-account-action="confirm-delete-user"
                data-user-id="${userRow.id}"
              >
                Confirm
              </button>
              <button
                type="button"
                class="btn-secondary btn-compact"
                data-account-action="cancel-delete-user"
              >
                Cancel
              </button>
            </div>
          `;
        } else {
          actionCellHtml = `
            <button
              type="button"
              class="btn-danger-ghost"
              data-account-action="prompt-delete-user"
              data-user-id="${userRow.id}"
            >
              Delete
            </button>
          `;
        }

        return `
          <tr>
            <td class="admin-col-user">
              <div class="admin-user-identity">
                <div class="admin-user-title">
                  <span class="admin-user-name">${escapeHtml(userRow.name)}</span>
                  ${roleBadgeHtml}
                </div>
                <div class="admin-user-email">${escapeHtml(userRow.email)}</div>
                <div class="admin-user-joined">Joined ${escapeHtml(formatIsoJoinDate(userRow.created_at))}</div>
              </div>
            </td>
            <td class="admin-col-num">${Number(userRow.habit_count) || 0}</td>
            <td class="admin-col-num">${Number(userRow.log_count) || 0}</td>
            <td class="admin-col-action">${actionCellHtml}</td>
          </tr>
        `;
      })
      .join("");

    bodyContentHtml = `
      <div class="admin-table-wrap">
        <table class="admin-users-table" aria-label="Registered users">
          <thead>
            <tr>
              <th scope="col" class="admin-col-user">Account</th>
              <th scope="col" class="admin-col-num">Habits</th>
              <th scope="col" class="admin-col-num">Logs</th>
              <th scope="col" class="admin-col-action">Action</th>
            </tr>
          </thead>
          <tbody>
            ${userRowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }

  return `
    <section id="admin-console-section" class="admin-console-section">
      <div class="admin-console-header">
        <div>
          <h3 class="modal-section-title admin-section-heading">Admin Console</h3>
          <p class="preset-items">Manage user accounts and re-seed portfolio demo data.</p>
        </div>
        <button type="button" class="btn-secondary" data-account-action="reset-guest">
          Reset Demo Data
        </button>
      </div>
      ${bodyContentHtml}
    </section>
  `;
}

async function refreshAdminConsoleDirectory() {
  if (!appState.currentUser?.is_admin) {
    return;
  }
  isLoadingAdminUsers = true;
  adminUsersError = "";
  const existingSection = document.getElementById("admin-console-section");
  if (existingSection && appState.isAccountModalOpen) {
    existingSection.outerHTML = buildAdminConsoleSectionHtml(appState.currentUser);
  }

  try {
    adminConsoleUsers = await api.getAdminUsers();
  } catch (error) {
    adminUsersError = error.message || "Could not load user directory.";
  } finally {
    isLoadingAdminUsers = false;
    if (appState.isAccountModalOpen && appState.currentUser?.is_admin) {
      const targetSection = document.getElementById("admin-console-section");
      if (targetSection) {
        targetSection.outerHTML = buildAdminConsoleSectionHtml(appState.currentUser);
      }
    }
  }
}

function buildAccountModalHtml(userProfile) {
  const initialChar = getUserInitial(userProfile.name || userProfile.email);
  const providerLabel = userProfile.is_demo
    ? "Demo Sandbox"
    : userProfile.auth_provider === "guest"
    ? "Guest Demo"
    : "Email";
  const adminBadgeHtml =
    userProfile.is_admin && !userProfile.is_demo
      ? '<span class="admin-role-badge">Admin</span>'
      : "";
  const demoNoticeHtml = userProfile.is_demo
    ? '<div class="preset-items">In-memory sandbox &mdash; changes reset on refresh</div>'
    : "";
  const currentThemeKey = resolveValidThemeKey(userProfile.theme || appState.activeTheme);
  const selectedRange = appState.selectedExportRange || "this_month";

  const themeCardsHtml = THEME_PRESETS.map((preset) => {
    const isSelected = preset.key === currentThemeKey;
    const swatchDotsHtml = preset.swatches
      .map(
        (hexColor) =>
          `<span class="theme-swatch-dot" style="background-color: ${hexColor}" aria-hidden="true"></span>`
      )
      .join("");

    return `
      <button
        type="button"
        class="theme-card ${isSelected ? "is-selected" : ""}"
        data-account-action="select-theme"
        data-theme="${preset.key}"
        aria-pressed="${isSelected}"
      >
        <span class="theme-card-top">
          <span class="theme-swatches">${swatchDotsHtml}</span>
          ${isSelected ? '<span class="theme-active-indicator">Active</span>' : ""}
        </span>
        <span class="theme-card-label">${escapeHtml(preset.label)}</span>
      </button>
    `;
  }).join("");

  return `
    <section>
      <h3 class="modal-section-title">Signed-In Profile</h3>
      <div class="account-profile-card">
        <div class="account-avatar-large" aria-hidden="true">${escapeHtml(initialChar)}</div>
        <div class="account-identity">
          <div class="account-name-row">
            <span class="account-name">${escapeHtml(userProfile.name)}</span>
            ${adminBadgeHtml}
            <span class="provider-badge">${escapeHtml(providerLabel)}</span>
          </div>
          <div class="account-email">${escapeHtml(userProfile.email)}</div>
          <div class="preset-items">Timezone: ${escapeHtml(userProfile.timezone || "Asia/Jakarta")}</div>
          ${demoNoticeHtml}
        </div>
      </div>
    </section>

    <section>
      <h3 class="modal-section-title">Display Name</h3>
      <form class="account-name-form" id="account-preferences-form">
        <input
          type="text"
          name="name"
          class="text-input"
          required
          maxlength="120"
          value="${escapeHtml(userProfile.name)}"
          aria-label="Display name"
        >
        <button type="submit" class="btn-secondary">Update</button>
      </form>
    </section>

    <section>
      <h3 class="modal-section-title">Theme Preset</h3>
      <div class="theme-picker-grid" role="group" aria-label="Theme presets">
        ${themeCardsHtml}
      </div>
    </section>

    <section>
      <h3 class="modal-section-title">Export Data</h3>
      <div class="export-controls-row">
        <select
          id="export-range-select"
          class="text-input export-select"
          aria-label="CSV export date range"
        >
          <option value="this_month" ${selectedRange === "this_month" ? "selected" : ""}>This Month</option>
          <option value="this_year" ${selectedRange === "this_year" ? "selected" : ""}>This Year</option>
          <option value="all_time" ${selectedRange === "all_time" ? "selected" : ""}>All Time</option>
        </select>
        <button type="button" class="btn-secondary" data-account-action="export-csv">
          Export CSV
        </button>
      </div>
    </section>

    ${buildAdminConsoleSectionHtml(userProfile)}

    <section>
      <button type="button" class="btn-logout" data-account-action="logout">
        Log Out
      </button>
    </section>
  `;
}

function openAccountModal() {
  if (!appState.currentUser) {
    return;
  }
  closeHabitModal();
  appState.isAccountModalOpen = true;
  confirmDeleteUserId = null;
  accountModalPanel?.classList.toggle("is-admin-modal", Boolean(appState.currentUser.is_admin));
  accountModalBody.innerHTML = buildAccountModalHtml(appState.currentUser);
  accountModalBackdrop.hidden = false;
  if (appState.currentUser.is_admin) {
    refreshAdminConsoleDirectory();
  }
}

function closeAccountModal() {
  appState.isAccountModalOpen = false;
  confirmDeleteUserId = null;
  if (accountModalBackdrop) {
    accountModalBackdrop.hidden = true;
  }
}

function navigateViaShellKey(navKey) {
  if (!appState.currentUser) {
    return;
  }
  if (navKey === "today") {
    const todayIso = getTodayIsoDate();
    const parsedToday = parseLocalIsoDate(todayIso);
    appState.selectedDate = todayIso;
    appState.selectedYear = parsedToday.getFullYear();
    appState.selectedMonth = parsedToday.getMonth() + 1;
    appState.currentView = "day";
    appState.daySubMode = "checklist";
    appState.expandedHabitIds.clear();
    refreshActiveView();
    return;
  }
  if (navKey === "weekly") {
    appState.currentView = "day";
    appState.daySubMode = "weekly";
    refreshActiveView();
    return;
  }
  if (navKey === "month") {
    appState.currentView = "month";
    refreshActiveView();
    return;
  }
  if (navKey === "year") {
    appState.currentView = "year";
    refreshActiveView();
    return;
  }
  if (navKey === "insights") {
    appState.currentView = "insights";
    refreshActiveView();
  }
}

function bindGlobalShellEvents() {
  setUnauthorizedHandler((reasonMessage) => {
    const hadUser = Boolean(appState.currentUser);
    showUnauthenticatedScreen();
    if (hadUser) {
      showToast(reasonMessage || "Session expired. Please sign in again.", true);
    }
  });

  focusTimer.mount(focusTimerContainer, {
    canCompleteHabit(_habitId, targetDateIso) {
      const user = appState.currentUser;
      if (!user) {
        return { canComplete: false, lockReason: "Sign in required." };
      }
      if (user.is_admin || user.is_demo) {
        return { canComplete: true, lockReason: "" };
      }
      const todayIso =
        activeDaySnapshot?.today_date ||
        activeWeekSnapshot?.today_date ||
        glanceTodaySnapshot?.today_date ||
        getTodayIsoDate();
      if (targetDateIso === todayIso) {
        return { canComplete: true, lockReason: "" };
      }
      const directionLabel = targetDateIso < todayIso ? "past" : "future";
      return {
        canComplete: false,
        lockReason: `Check-off locked for ${directionLabel} dates (only today can be marked complete).`,
      };
    },
    async onMarkHabitComplete(habitId, targetDateIso) {
      try {
        await api.upsertLog({
          habit_id: habitId,
          log_date: targetDateIso,
          completed: true,
        });
        showToast("Focus session complete \u2014 habit checked off.");
        await refreshActiveView();
        return true;
      } catch (error) {
        showToast(error.message || "Could not mark habit complete.", true);
        return false;
      }
    },
    onStateChange() {
      syncFocusTimerButtonHighlights();
    },
  });

  const handleShellNavClick = (event) => {
    const navBtn = event.target.closest("[data-shell-nav]");
    if (navBtn) {
      navigateViaShellKey(navBtn.dataset.shellNav);
      return;
    }
    const actionBtn = event.target.closest("[data-shell-action]");
    if (actionBtn?.dataset.shellAction === "open-habits-modal") {
      openHabitModal("manage");
    }
  };

  appSidebar?.addEventListener("click", handleShellNavClick);
  mobileBottomNav?.addEventListener("click", handleShellNavClick);

  document.getElementById("btn-sidebar-account")?.addEventListener("click", () => {
    openAccountModal();
  });

  document.getElementById("btn-mobile-account")?.addEventListener("click", () => {
    openAccountModal();
  });

  todayGlancePanel?.addEventListener("click", (event) => {
    const checkinBtn = event.target.closest('[data-checkin-action="set-score"]');
    if (checkinBtn && !checkinBtn.disabled) {
      handleSelectCheckinScore(
        checkinBtn.dataset.checkinDate,
        checkinBtn.dataset.checkinField,
        Number(checkinBtn.dataset.checkinScore)
      );
      return;
    }

    const actionBtn = event.target.closest("[data-glance-action]");
    if (!actionBtn || actionBtn.tagName === "INPUT" || actionBtn.disabled) {
      return;
    }
    const actionName = actionBtn.dataset.glanceAction;
    if (actionName === "open-today") {
      navigateViaShellKey("today");
    } else if (actionName === "open-habits") {
      openHabitModal("manage");
    } else if (actionName === "start-focus") {
      const todayIso = glanceTodaySnapshot?.date || getTodayIsoDate();
      focusTimer.openForHabit({
        habitId: Number(actionBtn.dataset.habitId),
        habitName: actionBtn.dataset.habitName,
        targetDateIso: todayIso,
      });
      syncFocusTimerButtonHighlights();
    } else if (actionName === "step-counter") {
      handleGlanceStepCounter(
        Number(actionBtn.dataset.habitId),
        Number(actionBtn.dataset.delta)
      );
    } else if (actionName === "toggle-skip") {
      const currentlySkipped = actionBtn.dataset.currentlySkipped === "true";
      handleGlanceToggleSkip(Number(actionBtn.dataset.habitId), !currentlySkipped);
    }
  });

  todayGlancePanel?.addEventListener("change", (event) => {
    const checkbox = event.target.closest('[data-glance-action="toggle-habit"]');
    if (!checkbox || checkbox.disabled) {
      return;
    }
    handleGlanceTodayToggle(Number(checkbox.dataset.habitId), checkbox.checked, checkbox);
  });

  document.getElementById("btn-demo-reset")?.addEventListener("click", async (event) => {
    if (!appState.currentUser?.is_demo) {
      return;
    }
    const resetBtn = event.currentTarget;
    resetBtn.disabled = true;
    try {
      const resetProfile = await api.resetDemoSandbox();
      appState.currentUser = resetProfile;
      applyThemePreference(resetProfile.theme, { persistToStorage: false });
      await syncBrowserTimezoneSilently();
      appState.expandedHabitIds.clear();
      appState.editingHabitId = null;
      appState.confirmDeleteHabitId = null;
      syncNavigationChrome();
      if (appState.isModalOpen) {
        await renderModalContents("manage");
      }
      if (appState.isAccountModalOpen) {
        accountModalBody.innerHTML = buildAccountModalHtml(appState.currentUser);
      }
      await refreshActiveView();
      showToast("Demo sandbox reset to initial state.");
    } catch (error) {
      showToast(error.message || "Could not reset demo sandbox.", true);
    } finally {
      resetBtn.disabled = false;
    }
  });

  document.getElementById("btn-demo-register")?.addEventListener("click", () => {
    performLogout("", "register");
  });

  document.getElementById("btn-close-modal")?.addEventListener("click", () => {
    closeHabitModal();
  });

  document.getElementById("btn-close-account-modal")?.addEventListener("click", () => {
    closeAccountModal();
  });

  modalBackdrop?.addEventListener("click", (event) => {
    if (event.target === modalBackdrop) {
      closeHabitModal();
    }
  });

  accountModalBackdrop?.addEventListener("click", (event) => {
    if (event.target === accountModalBackdrop) {
      closeAccountModal();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (appState.isModalOpen) {
        closeHabitModal();
      }
      if (appState.isAccountModalOpen) {
        closeAccountModal();
      }
    }
  });

  accountModalBody?.addEventListener("change", (event) => {
    const rangeSelect = event.target.closest("#export-range-select");
    if (rangeSelect) {
      appState.selectedExportRange = rangeSelect.value;
    }
  });

  accountModalBody?.addEventListener("click", async (event) => {
    const actionTarget = event.target.closest("[data-account-action]");
    if (!actionTarget) {
      return;
    }
    const accountAction = actionTarget.dataset.accountAction;

    if (accountAction === "logout") {
      performLogout("Signed out.");
      return;
    }

    if (accountAction === "select-theme" && appState.currentUser) {
      const nextTheme = resolveValidThemeKey(actionTarget.dataset.theme);
      const previousTheme = resolveValidThemeKey(
        appState.currentUser.theme || appState.activeTheme
      );
      if (nextTheme === previousTheme) {
        return;
      }

      const shouldPersistTheme = !appState.currentUser.is_demo;
      applyThemePreference(nextTheme, { persistToStorage: shouldPersistTheme });
      appState.currentUser.theme = nextTheme;
      accountModalBody.innerHTML = buildAccountModalHtml(appState.currentUser);

      try {
        const updatedProfile = await api.updatePreferences({ theme: nextTheme });
        appState.currentUser = updatedProfile;
        applyThemePreference(updatedProfile.theme, { persistToStorage: shouldPersistTheme });
        if (appState.isAccountModalOpen) {
          accountModalBody.innerHTML = buildAccountModalHtml(updatedProfile);
        }
      } catch (error) {
        applyThemePreference(previousTheme, { persistToStorage: shouldPersistTheme });
        if (appState.currentUser) {
          appState.currentUser.theme = previousTheme;
          if (appState.isAccountModalOpen) {
            accountModalBody.innerHTML = buildAccountModalHtml(appState.currentUser);
          }
        }
        showToast(error.message || "Could not save theme preference.", true);
      }
      return;
    }

    if (accountAction === "export-csv" && appState.currentUser) {
      const rangeSelect = document.getElementById("export-range-select");
      const rangeKey = rangeSelect ? rangeSelect.value : appState.selectedExportRange;
      appState.selectedExportRange = rangeKey;
      const dateBounds = getExportDateRange(rangeKey);

      actionTarget.disabled = true;
      const originalLabel = actionTarget.textContent;
      actionTarget.textContent = "Exporting...";

      try {
        const { blob, filename } = await api.downloadCsvExport(dateBounds);
        const downloadUrl = window.URL.createObjectURL(blob);
        const downloadLink = document.createElement("a");
        downloadLink.href = downloadUrl;
        downloadLink.download = filename;
        document.body.appendChild(downloadLink);
        downloadLink.click();
        downloadLink.remove();
        window.URL.revokeObjectURL(downloadUrl);
        showToast(`Exported ${filename}.`);
      } catch (error) {
        if (appState.currentUser) {
          showToast(error.message || "Could not export CSV.", true);
        }
      } finally {
        actionTarget.disabled = false;
        actionTarget.textContent = originalLabel;
      }
      return;
    }

    if (accountAction === "prompt-delete-user" && appState.currentUser?.is_admin) {
      confirmDeleteUserId = Number(actionTarget.dataset.userId);
      const adminSection = document.getElementById("admin-console-section");
      if (adminSection) {
        adminSection.outerHTML = buildAdminConsoleSectionHtml(appState.currentUser);
      }
      return;
    }

    if (accountAction === "cancel-delete-user" && appState.currentUser?.is_admin) {
      confirmDeleteUserId = null;
      const adminSection = document.getElementById("admin-console-section");
      if (adminSection) {
        adminSection.outerHTML = buildAdminConsoleSectionHtml(appState.currentUser);
      }
      return;
    }

    if (accountAction === "confirm-delete-user" && appState.currentUser?.is_admin) {
      const targetUserId = Number(actionTarget.dataset.userId);
      actionTarget.disabled = true;
      try {
        await api.deleteAdminUser(targetUserId);
        confirmDeleteUserId = null;
        adminConsoleUsers = adminConsoleUsers.filter((row) => row.id !== targetUserId);
        const adminSection = document.getElementById("admin-console-section");
        if (adminSection && appState.isAccountModalOpen) {
          adminSection.outerHTML = buildAdminConsoleSectionHtml(appState.currentUser);
        }
        showToast("User account deleted.");
      } catch (error) {
        actionTarget.disabled = false;
        showToast(error.message || "Could not delete user.", true);
      }
      return;
    }

    if (accountAction === "reset-guest" && appState.currentUser?.is_admin) {
      actionTarget.disabled = true;
      const originalLabel = actionTarget.textContent;
      actionTarget.textContent = "Resetting...";
      try {
        const result = await api.resetGuestDemo();
        confirmDeleteUserId = null;
        showToast(`Demo data reset (${result.habit_count} habits, ${result.log_count} logs).`);
        await refreshAdminConsoleDirectory();
      } catch (error) {
        showToast(error.message || "Could not reset demo data.", true);
      } finally {
        actionTarget.disabled = false;
        actionTarget.textContent = originalLabel;
      }
    }
  });

  accountModalBody?.addEventListener("submit", async (event) => {
    const preferencesForm = event.target.closest("#account-preferences-form");
    if (!preferencesForm) {
      return;
    }
    event.preventDefault();
    const formData = new FormData(preferencesForm);
    const nextName = String(formData.get("name") || "").trim();
    if (!nextName) {
      showToast("Display name cannot be empty.", true);
      return;
    }
    try {
      const updatedUser = await api.updatePreferences({ name: nextName });
      appState.currentUser = updatedUser;
      syncNavigationChrome();
      accountModalBody.innerHTML = buildAccountModalHtml(updatedUser);
      showToast("Profile updated.");
    } catch (error) {
      showToast(error.message || "Could not update profile.", true);
    }
  });

  modalBody?.addEventListener("click", async (event) => {
    const actionBtn = event.target.closest("[data-modal-action]");
    if (!actionBtn || actionBtn.disabled) {
      return;
    }
    const modalAction = actionBtn.dataset.modalAction;

    if (modalAction === "select-routine-group") {
      const scopeKey = actionBtn.dataset.scope;
      const routineKey = actionBtn.dataset.routine || "anytime";
      if (scopeKey === "edit") {
        appState.editRoutineGroup = routineKey;
      } else {
        appState.createRoutineGroup = routineKey;
      }
      syncRoutinePickerDom(scopeKey, routineKey);
      return;
    }

    if (modalAction === "select-habit-type") {
      const scopeKey = actionBtn.dataset.scope;
      const habitType = actionBtn.dataset.habitType === "counter" ? "counter" : "checkbox";
      if (scopeKey === "edit") {
        appState.editHabitType = habitType;
      } else {
        appState.createHabitType = habitType;
      }
      syncHabitTypePickerDom(scopeKey, habitType);
      return;
    }

    if (modalAction === "move-habit") {
      const habitId = Number(actionBtn.dataset.habitId);
      const direction = Number(actionBtn.dataset.direction);
      const activeHabits = cachedModalHabits.filter(
        (item) => !item.is_archived && item.is_active
      );
      const targetHabit = activeHabits.find((item) => item.id === habitId);
      if (!targetHabit || (direction !== -1 && direction !== 1)) {
        return;
      }
      const routineKey = targetHabit.routine_group || "anytime";
      const siblings = activeHabits.filter(
        (item) => (item.routine_group || "anytime") === routineKey
      );
      const currentIndex = siblings.findIndex((item) => item.id === habitId);
      const swapIndex = currentIndex + direction;
      if (currentIndex < 0 || swapIndex < 0 || swapIndex >= siblings.length) {
        return;
      }

      const reorderedSiblings = [...siblings];
      const [movedHabit] = reorderedSiblings.splice(currentIndex, 1);
      reorderedSiblings.splice(swapIndex, 0, movedHabit);

      const reorderItems = [];
      let nextOrder = 0;
      for (const group of ROUTINE_GROUPS) {
        const groupList =
          group.key === routineKey
            ? reorderedSiblings
            : activeHabits.filter(
                (item) => (item.routine_group || "anytime") === group.key
              );
        for (const item of groupList) {
          reorderItems.push({ id: item.id, sort_order: nextOrder });
          nextOrder += 1;
        }
      }

      actionBtn.disabled = true;
      try {
        await api.reorderHabits(reorderItems);
        await renderModalContents("manage");
        await refreshActiveView();
      } catch (error) {
        actionBtn.disabled = false;
        showToast(error.message || "Could not reorder habits.", true);
      }
      return;
    }

    if (modalAction === "toggle-schedule-day") {
      const scopeKey = actionBtn.dataset.scope;
      const dayNumber = Number(actionBtn.dataset.day);
      const targetKey = scopeKey === "edit" ? "editScheduleDays" : "createScheduleDays";
      const currentDays = new Set(appState[targetKey]);
      if (currentDays.has(dayNumber)) {
        if (currentDays.size <= 1) {
          showToast("Select at least one scheduled weekday.", true);
          return;
        }
        currentDays.delete(dayNumber);
      } else {
        currentDays.add(dayNumber);
      }
      appState[targetKey] = [...currentDays].sort((a, b) => a - b);
      syncSchedulePickerDom(scopeKey, appState[targetKey]);
      return;
    }

    if (modalAction === "schedule-preset") {
      const scopeKey = actionBtn.dataset.scope;
      const targetKey = scopeKey === "edit" ? "editScheduleDays" : "createScheduleDays";
      const parsedDays = String(actionBtn.dataset.days || "")
        .split(",")
        .map((token) => Number(token))
        .filter((num) => !Number.isNaN(num) && num >= 0 && num <= 6);
      if (parsedDays.length > 0) {
        appState[targetKey] = parsedDays;
        syncSchedulePickerDom(scopeKey, parsedDays);
      }
      return;
    }

    if (modalAction === "apply-preset") {
      try {
        const result = await api.applyPreset(actionBtn.dataset.preset);
        const feedbackMsg =
          result.added_count > 0
            ? `Added ${result.added_count} starter habit${result.added_count === 1 ? "" : "s"}.`
            : "All habits in this preset are already active.";
        showToast(feedbackMsg);
        await renderModalContents("presets");
        await refreshActiveView();
      } catch (error) {
        showToast(error.message || "Could not apply preset.", true);
      }
    } else if (modalAction === "start-edit") {
      const habitId = Number(actionBtn.dataset.habitId);
      const matched = cachedModalHabits.find((item) => item.id === habitId);
      const matchedTarget = Math.max(1, Number(matched?.target_value) || 1);
      appState.editingHabitId = habitId;
      appState.confirmDeleteHabitId = null;
      appState.editScheduleDays = Array.isArray(matched?.schedule_days)
        ? [...matched.schedule_days]
        : [0, 1, 2, 3, 4, 5, 6];
      appState.editRoutineGroup = matched?.routine_group || "anytime";
      appState.editHabitType = matchedTarget > 1 ? "counter" : "checkbox";
      appState.editTargetValue = matchedTarget > 1 ? matchedTarget : 8;
      appState.editTargetUnit = matched?.target_unit || "";
      modalBody.innerHTML = buildModalContentHtml(cachedModalHabits);
    } else if (modalAction === "cancel-edit") {
      appState.editingHabitId = null;
      modalBody.innerHTML = buildModalContentHtml(cachedModalHabits);
    } else if (modalAction === "archive-habit") {
      try {
        await api.archiveHabit(Number(actionBtn.dataset.habitId));
        appState.confirmDeleteHabitId = null;
        showToast("Habit archived. Historical progress preserved.");
        await renderModalContents("manage");
        await refreshActiveView();
      } catch (error) {
        showToast(error.message || "Could not archive habit.", true);
      }
    } else if (modalAction === "restore-habit") {
      try {
        await api.unarchiveHabit(Number(actionBtn.dataset.habitId));
        appState.confirmDeleteHabitId = null;
        showToast("Habit restored to active list.");
        await renderModalContents("manage");
        await refreshActiveView();
      } catch (error) {
        showToast(error.message || "Could not restore habit.", true);
      }
    } else if (modalAction === "prompt-permanent-delete") {
      appState.confirmDeleteHabitId = Number(actionBtn.dataset.habitId);
      modalBody.innerHTML = buildModalContentHtml(cachedModalHabits);
    } else if (modalAction === "cancel-permanent-delete") {
      appState.confirmDeleteHabitId = null;
      modalBody.innerHTML = buildModalContentHtml(cachedModalHabits);
    } else if (modalAction === "confirm-permanent-delete") {
      try {
        await api.deleteHabit(Number(actionBtn.dataset.habitId));
        appState.confirmDeleteHabitId = null;
        showToast("Habit permanently deleted.");
        await renderModalContents("manage");
        await refreshActiveView();
      } catch (error) {
        showToast(error.message || "Could not delete habit.", true);
      }
    }
  });

  modalBody?.addEventListener("submit", async (event) => {
    const formElement = event.target.closest("[data-modal-form]");
    if (!formElement) {
      return;
    }
    event.preventDefault();
    const formType = formElement.dataset.modalForm;
    const formData = new FormData(formElement);
    const nameValue = String(formData.get("name") || "").trim();
    const categoryValue = String(formData.get("category") || "").trim();

    if (!nameValue) {
      showToast("Habit name cannot be empty.", true);
      return;
    }

    const resolveGoalPayload = (habitType) => {
      if (habitType !== "counter") {
        return { target_value: 1, target_unit: null };
      }
      const rawTarget = Number(formData.get("target_value"));
      if (!Number.isInteger(rawTarget) || rawTarget < 2 || rawTarget > 999) {
        throw new Error("Counter target must be a whole number between 2 and 999.");
      }
      const rawUnit = String(formData.get("target_unit") || "").trim();
      return {
        target_value: rawTarget,
        target_unit: rawUnit || null,
      };
    };

    if (formType === "create-habit") {
      try {
        const goalFields = resolveGoalPayload(appState.createHabitType);
        await api.createHabit({
          name: nameValue,
          category: categoryValue || null,
          routine_group: appState.createRoutineGroup,
          target_value: goalFields.target_value,
          target_unit: goalFields.target_unit,
          schedule_days: appState.createScheduleDays,
        });
        appState.createScheduleDays = [0, 1, 2, 3, 4, 5, 6];
        appState.createRoutineGroup = "anytime";
        appState.createHabitType = "checkbox";
        appState.createTargetValue = 8;
        appState.createTargetUnit = "";
        showToast("Habit added.");
        await renderModalContents("add");
        await refreshActiveView();
      } catch (error) {
        showToast(error.message || "Could not create habit.", true);
      }
    } else if (formType === "edit-habit") {
      const habitId = Number(formElement.dataset.habitId);
      try {
        const goalFields = resolveGoalPayload(appState.editHabitType);
        await api.updateHabit(habitId, {
          name: nameValue,
          category: categoryValue || null,
          routine_group: appState.editRoutineGroup,
          target_value: goalFields.target_value,
          target_unit: goalFields.target_unit,
          schedule_days: appState.editScheduleDays,
        });
        appState.editingHabitId = null;
        showToast("Habit updated.");
        await renderModalContents("manage");
        await refreshActiveView();
      } catch (error) {
        showToast(error.message || "Could not update habit.", true);
      }
    }
  });
}

async function initializeApplication() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore service worker registration errors in unsupported contexts.
      });
    });
  }

  bindGlobalShellEvents();

  const storedToken = getAuthToken();
  if (!storedToken) {
    showUnauthenticatedScreen();
    return;
  }

  try {
    const profile = await api.getMe();
    if (profile.is_demo) {
      const demoProfile = await api.initDemoSandbox();
      appState.currentUser = demoProfile;
      applyThemePreference(demoProfile.theme, { persistToStorage: false });
    } else {
      appState.currentUser = profile;
      applyThemePreference(profile.theme, { persistToStorage: true });
    }
    await syncBrowserTimezoneSilently();
    syncNavigationChrome();
    await refreshActiveView();
  } catch {
    showUnauthenticatedScreen();
  }
}

initializeApplication();
