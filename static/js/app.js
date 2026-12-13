import {
  api,
  clearAuthToken,
  getAuthToken,
  setAuthToken,
  setUnauthorizedHandler,
} from "./api.js";
import {
  SCHEDULE_PRESETS,
  SCHEDULE_WEEKDAYS,
  THEME_PRESETS,
  appState,
  applyThemePreference,
  detectBrowserTimezone,
  escapeHtml,
  formatScheduleSummary,
  getExportDateRange,
  getTodayIsoDate,
  getUserInitial,
  parseLocalIsoDate,
  resolveValidThemeKey,
} from "./state.js";
import { renderAuthView } from "./views/authView.js";
import { renderDayView, updateOptimisticDailyBar } from "./views/dayView.js";
import { renderMonthView } from "./views/monthView.js";
import { renderYearView } from "./views/yearView.js";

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

const appRoot = document.getElementById("app-root");
const bottomNavBar = document.getElementById("bottom-nav-bar");
const profileInitialLabel = document.getElementById("profile-initial-label");
const modalBackdrop = document.getElementById("habit-modal-backdrop");
const modalBody = document.getElementById("habit-modal-body");
const accountModalBackdrop = document.getElementById("account-modal-backdrop");
const accountModalBody = document.getElementById("account-modal-body");
const toastBanner = document.getElementById("toast-banner");

let activeDaySnapshot = null;
let cachedModalHabits = [];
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

function syncNavigationChrome() {
  const isAuthenticated = Boolean(appState.currentUser);
  if (bottomNavBar) {
    bottomNavBar.hidden = !isAuthenticated;
  }
  if (isAuthenticated && profileInitialLabel) {
    profileInitialLabel.textContent = getUserInitial(
      appState.currentUser.name || appState.currentUser.email
    );
  }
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
          await completeSignIn(authResponse, "Signed in to Guest Demo Mode.");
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
  setAuthToken(authResponse.access_token);
  appState.currentUser = authResponse.user;
  applyThemePreference(authResponse.user.theme);
  await syncBrowserTimezoneSilently();
  appState.currentView = "year";
  appState.expandedHabitIds.clear();
  syncNavigationChrome();
  if (welcomeMessage) {
    showToast(welcomeMessage);
  }
  await refreshActiveView();
}

function performLogout(feedbackMessage = "Signed out.") {
  clearAuthToken();
  appState.authTab = "login";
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

  try {
    if (appState.currentView === "year") {
      const yearData = await api.getYearCalendar(appState.selectedYear);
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
      return;
    }

    if (appState.currentView === "month") {
      const monthData = await api.getMonthCalendar(
        appState.selectedYear,
        appState.selectedMonth
      );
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
          refreshActiveView();
        },
        onOpenModal(sectionKey) {
          openHabitModal(sectionKey);
        },
      });
      return;
    }

    const isWeeklyMode = appState.daySubMode === "weekly";
    const [dayData, weekData] = await Promise.all([
      isWeeklyMode ? Promise.resolve(null) : api.getDayCalendar(appState.selectedDate),
      isWeeklyMode ? api.getWeekCalendar(appState.selectedDate) : Promise.resolve(null),
    ]);

    activeDaySnapshot = dayData;

    const dayViewHandlers = {
      onBackToMonth() {
        const parsed = parseLocalIsoDate(appState.selectedDate);
        appState.selectedYear = parsed.getFullYear();
        appState.selectedMonth = parsed.getMonth() + 1;
        appState.currentView = "month";
        refreshActiveView();
      },
      onChangeSubMode(nextMode) {
        if (appState.daySubMode === nextMode) {
          return;
        }
        appState.daySubMode = nextMode;
        refreshActiveView();
      },
      onSelectDate(nextIsoDate) {
        const parsed = parseLocalIsoDate(nextIsoDate);
        appState.selectedDate = nextIsoDate;
        appState.selectedYear = parsed.getFullYear();
        appState.selectedMonth = parsed.getMonth() + 1;
        appState.expandedHabitIds.clear();
        refreshActiveView();
      },
      onToggleRestGroup(isOpen) {
        appState.isRestDayGroupOpen = isOpen;
      },
      onToggleDailyCheckbox: handleOptimisticDailyToggle,
      onToggleDetailsDrawer(habitId) {
        if (appState.expandedHabitIds.has(habitId)) {
          appState.expandedHabitIds.delete(habitId);
        } else {
          appState.expandedHabitIds.add(habitId);
        }
        if (activeDaySnapshot) {
          renderDayView(
            appRoot,
            {
              selectedDate: appState.selectedDate,
              subMode: appState.daySubMode,
              dayData: activeDaySnapshot,
              weekData: null,
              expandedHabitIds: appState.expandedHabitIds,
              isRestDayGroupOpen: appState.isRestDayGroupOpen,
            },
            dayViewHandlers
          );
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

    renderDayView(
      appRoot,
      {
        selectedDate: appState.selectedDate,
        subMode: appState.daySubMode,
        dayData,
        weekData,
        expandedHabitIds: appState.expandedHabitIds,
        isRestDayGroupOpen: appState.isRestDayGroupOpen,
      },
      dayViewHandlers
    );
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
    const isDueOrCompleted = item.is_scheduled !== false || item.completed;
    if (isDueOrCompleted) {
      totalCount += 1;
      if (item.completed) {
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

  const previousCompleted = targetHabit.completed;
  targetHabit.completed = isCompleted;

  const rowElement = checkboxElement.closest("[data-habit-row]");
  if (rowElement) {
    rowElement.classList.toggle("is-completed", isCompleted);
  }

  const { completedCount, totalCount } = computeOptimisticScheduledTally(
    activeDaySnapshot.habits
  );
  activeDaySnapshot.completed_count = completedCount;
  activeDaySnapshot.total_count = totalCount;
  activeDaySnapshot.daily_progress_percent =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 1000) / 10 : 0;

  updateOptimisticDailyBar(completedCount, totalCount);

  try {
    const upsertResult = await api.upsertLog({
      habit_id: habitId,
      log_date: appState.selectedDate,
      completed: isCompleted,
    });

    activeDaySnapshot.completed_count = upsertResult.completed_count;
    activeDaySnapshot.total_count = upsertResult.total_count;
    activeDaySnapshot.daily_progress_percent = upsertResult.daily_progress_percent;
    updateOptimisticDailyBar(upsertResult.completed_count, upsertResult.total_count);
  } catch (error) {
    if (!appState.currentUser) {
      return;
    }
    targetHabit.completed = previousCompleted;
    checkboxElement.checked = previousCompleted;
    if (rowElement) {
      rowElement.classList.toggle("is-completed", previousCompleted);
    }
    const revertedTally = computeOptimisticScheduledTally(activeDaySnapshot.habits);
    updateOptimisticDailyBar(revertedTally.completedCount, revertedTally.totalCount);
    showToast(error.message || "Could not update habit log.", true);
  }
}

async function handleSaveLogDetails(habitId, noteText, docLinkText) {
  const matchedHabit = activeDaySnapshot?.habits.find((item) => item.habit_id === habitId);
  const isCompleted = matchedHabit ? Boolean(matchedHabit.completed) : false;

  try {
    await api.upsertLog({
      habit_id: habitId,
      log_date: appState.selectedDate,
      completed: isCompleted,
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
  try {
    await api.upsertLog({
      habit_id: habitId,
      log_date: dateIso,
      completed: shouldComplete,
    });
    await refreshActiveView();
  } catch (error) {
    if (appState.currentUser) {
      showToast(error.message || "Could not update weekly entry.", true);
    }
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

function buildModalContentHtml(allHabits) {
  const activeHabits = allHabits.filter((habit) => !habit.is_archived && habit.is_active);
  const archivedHabits = allHabits.filter((habit) => habit.is_archived || !habit.is_active);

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
                    ${buildScheduleSelectorHtml(appState.editScheduleDays, "edit")}
                    <div class="details-actions">
                      <button type="button" class="btn-secondary" data-modal-action="cancel-edit">Cancel</button>
                      <button type="submit" class="btn-primary">Save Changes</button>
                    </div>
                  </form>
                </div>
              `;
            }

            const categoryTag = habit.category
              ? `<span class="category-tag">${escapeHtml(habit.category)}</span>`
              : "";
            const scheduleTag = `<span class="category-tag">${escapeHtml(
              formatScheduleSummary(habit.schedule_days)
            )}</span>`;

            return `
              <div class="manage-item">
                <div class="habit-title-group">
                  <span class="habit-name">${escapeHtml(habit.name)}</span>
                  ${categoryTag}
                  ${scheduleTag}
                </div>
                <div class="habit-actions">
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

function buildAccountModalHtml(userProfile) {
  const initialChar = getUserInitial(userProfile.name || userProfile.email);
  const providerLabel =
    userProfile.auth_provider === "guest" ? "Guest Demo" : "Email";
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
            <span class="provider-badge">${escapeHtml(providerLabel)}</span>
          </div>
          <div class="account-email">${escapeHtml(userProfile.email)}</div>
          <div class="preset-items">Timezone: ${escapeHtml(userProfile.timezone || "Asia/Jakarta")}</div>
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
  accountModalBody.innerHTML = buildAccountModalHtml(appState.currentUser);
  accountModalBackdrop.hidden = false;
}

function closeAccountModal() {
  appState.isAccountModalOpen = false;
  if (accountModalBackdrop) {
    accountModalBackdrop.hidden = true;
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

  document.getElementById("btn-jump-today")?.addEventListener("click", () => {
    if (!appState.currentUser) {
      return;
    }
    const todayIso = getTodayIsoDate();
    const parsedToday = parseLocalIsoDate(todayIso);
    appState.selectedDate = todayIso;
    appState.selectedYear = parsedToday.getFullYear();
    appState.selectedMonth = parsedToday.getMonth() + 1;
    appState.currentView = "day";
    appState.expandedHabitIds.clear();
    refreshActiveView();
  });

  document.getElementById("btn-open-manage")?.addEventListener("click", () => {
    openHabitModal("manage");
  });

  document.getElementById("btn-open-presets")?.addEventListener("click", () => {
    openHabitModal("presets");
  });

  document.getElementById("btn-open-account")?.addEventListener("click", () => {
    openAccountModal();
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

      applyThemePreference(nextTheme);
      appState.currentUser.theme = nextTheme;
      accountModalBody.innerHTML = buildAccountModalHtml(appState.currentUser);

      try {
        const updatedProfile = await api.updatePreferences({ theme: nextTheme });
        appState.currentUser = updatedProfile;
        applyThemePreference(updatedProfile.theme);
        if (appState.isAccountModalOpen) {
          accountModalBody.innerHTML = buildAccountModalHtml(updatedProfile);
        }
      } catch (error) {
        applyThemePreference(previousTheme);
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
    if (!actionBtn) {
      return;
    }
    const modalAction = actionBtn.dataset.modalAction;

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
      appState.editingHabitId = habitId;
      appState.confirmDeleteHabitId = null;
      appState.editScheduleDays = Array.isArray(matched?.schedule_days)
        ? [...matched.schedule_days]
        : [0, 1, 2, 3, 4, 5, 6];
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

    if (formType === "create-habit") {
      try {
        await api.createHabit({
          name: nameValue,
          category: categoryValue || null,
          schedule_days: appState.createScheduleDays,
        });
        appState.createScheduleDays = [0, 1, 2, 3, 4, 5, 6];
        showToast("Habit added.");
        await renderModalContents("add");
        await refreshActiveView();
      } catch (error) {
        showToast(error.message || "Could not create habit.", true);
      }
    } else if (formType === "edit-habit") {
      const habitId = Number(formElement.dataset.habitId);
      try {
        await api.updateHabit(habitId, {
          name: nameValue,
          category: categoryValue || null,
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
  bindGlobalShellEvents();

  const storedToken = getAuthToken();
  if (!storedToken) {
    showUnauthenticatedScreen();
    return;
  }

  try {
    const profile = await api.getMe();
    appState.currentUser = profile;
    applyThemePreference(profile.theme);
    await syncBrowserTimezoneSilently();
    syncNavigationChrome();
    await refreshActiveView();
  } catch {
    showUnauthenticatedScreen();
  }
}

initializeApplication();
