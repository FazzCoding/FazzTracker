import {
  MONTH_NAMES,
  WEEKDAY_LETTERS,
  addDaysToIsoDate,
  escapeHtml,
  formatPercentValue,
  formatScheduleSummary,
  formatSelectedDateHeading,
  formatShortDayMonth,
  getTodayIsoDate,
  getWeekDatesForIso,
  normalizeSafeExternalUrl,
  parseLocalIsoDate,
} from "../state.js";

function getLockMetadata(targetDateIso, todayIso) {
  if (targetDateIso < todayIso) {
    return {
      isLocked: true,
      badgeLabel: "Past date \u2014 checkboxes locked",
      tooltip: "Past date \u2014 checkbox locked",
    };
  }
  if (targetDateIso > todayIso) {
    return {
      isLocked: true,
      badgeLabel: "Future date \u2014 checkboxes locked",
      tooltip: "Future date \u2014 checkbox locked",
    };
  }
  return {
    isLocked: false,
    badgeLabel: "",
    tooltip: "",
  };
}

function buildWeekStripHtml(selectedDateIso, todayIso) {
  const weekDates = getWeekDatesForIso(selectedDateIso);

  const dayButtonsHtml = weekDates
    .map((isoDate, index) => {
      const parsedDay = parseLocalIsoDate(isoDate);
      const dayNumber = parsedDay.getDate();
      const isSelected = isoDate === selectedDateIso;
      const isToday = isoDate === todayIso;

      const circleClasses = ["week-day-circle"];
      if (isSelected) {
        circleClasses.push("is-selected");
        if (isToday) {
          circleClasses.push("is-today");
        }
      } else if (isToday) {
        circleClasses.push("is-today-unselected");
      }

      return `
        <button
          type="button"
          class="week-day-btn"
          data-action="select-week-date"
          data-date="${isoDate}"
          aria-pressed="${isSelected}"
          aria-label="Select ${formatSelectedDateHeading(isoDate)}"
        >
          <span class="week-day-letter">${WEEKDAY_LETTERS[index]}</span>
          <span class="${circleClasses.join(" ")}">${dayNumber}</span>
        </button>
      `;
    })
    .join("");

  return `
    <section class="week-strip-bar" aria-label="Week navigation">
      <button type="button" class="week-step-btn" data-action="prev-week" aria-label="Previous week">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="week-strip-days">${dayButtonsHtml}</div>
      <button type="button" class="week-step-btn" data-action="next-week" aria-label="Next week">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </section>
  `;
}

function buildSingleHabitRowHtml(habitItem, expandedHabitIds, lockMeta, isRestDayRow) {
  const isChecked = Boolean(habitItem.completed);
  const isExpanded = expandedHabitIds.has(habitItem.habit_id);
  const hasNote = Boolean(habitItem.note);
  const safeExternalUrl = normalizeSafeExternalUrl(habitItem.doc_link);
  const hasDocLink = Boolean(safeExternalUrl);
  const hasAnyDetails = hasNote || Boolean(habitItem.doc_link);

  const isCheckboxDisabled = lockMeta.isLocked || isRestDayRow;
  const checkboxTooltip = lockMeta.isLocked
    ? lockMeta.tooltip
    : isRestDayRow
    ? "Rest day \u2014 not scheduled today"
    : "";

  const itemClasses = ["habit-item"];
  if (isChecked) {
    itemClasses.push("is-completed");
  }
  if (habitItem.is_archived || !habitItem.is_active) {
    itemClasses.push("is-archived");
  }
  if (isRestDayRow) {
    itemClasses.push("is-rest-day");
  }

  const categoryBadgeHtml = habitItem.category
    ? `<span class="category-tag">${escapeHtml(habitItem.category)}</span>`
    : "";
  const scheduleSummary = formatScheduleSummary(habitItem.schedule_days);
  const scheduleBadgeHtml =
    scheduleSummary !== "Every day"
      ? `<span class="category-tag">${escapeHtml(scheduleSummary)}</span>`
      : "";
  const restBadgeHtml = isRestDayRow
    ? `<span class="category-tag rest-day-tag">Rest Day</span>`
    : "";
  const archivedBadgeHtml =
    habitItem.is_archived || !habitItem.is_active
      ? `<span class="category-tag archived-tag">Archived</span>`
      : "";

  const linkButtonHtml = hasDocLink
    ? `
      <a
        href="${escapeHtml(safeExternalUrl)}"
        target="_blank"
        rel="noopener noreferrer"
        class="row-icon-btn row-link-btn"
        title="Open documentation link"
        aria-label="Open documentation link for ${escapeHtml(habitItem.name)}"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M6.5 9.5L9.5 6.5M7 4.5L8.2 3.3C9.3 2.2 11.1 2.2 12.2 3.3C13.3 4.4 13.3 6.2 12.2 7.3L11 8.5M9 11.5L7.8 12.7C6.7 13.8 4.9 13.8 3.8 12.7C2.7 11.6 2.7 9.8 3.8 8.7L5 7.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </a>
    `
    : "";

  const notePreviewHtml =
    hasNote && !isExpanded
      ? `<div class="habit-note-preview">${escapeHtml(habitItem.note)}</div>`
      : "";

  const drawerHtml = isExpanded
    ? `
      <form class="habit-details-drawer" data-form="save-log-details" data-habit-id="${habitItem.habit_id}">
        <div class="details-grid">
          <div>
            <label class="field-label" for="note-input-${habitItem.habit_id}">Note (optional)</label>
            <input
              id="note-input-${habitItem.habit_id}"
              name="note"
              type="text"
              class="text-input"
              maxlength="2000"
              placeholder="Quick reflection or progress note"
              value="${escapeHtml(habitItem.note || "")}"
            >
          </div>
          <div>
            <label class="field-label" for="link-input-${habitItem.habit_id}">Documentation Link (optional)</label>
            <input
              id="link-input-${habitItem.habit_id}"
              name="doc_link"
              type="text"
              class="text-input"
              maxlength="500"
              placeholder="https://docs.google.com/..."
              value="${escapeHtml(habitItem.doc_link || "")}"
            >
          </div>
        </div>
        <div class="details-actions">
          <button
            type="button"
            class="btn-secondary"
            data-action="toggle-details"
            data-habit-id="${habitItem.habit_id}"
          >
            Cancel
          </button>
          <button type="submit" class="btn-primary">
            Save Details
          </button>
        </div>
      </form>
    `
    : "";

  const titleAttr = checkboxTooltip ? `title="${escapeHtml(checkboxTooltip)}"` : "";

  return `
    <div class="${itemClasses.join(" ")}" data-habit-row="${habitItem.habit_id}">
      <div class="habit-row">
        <label class="habit-check-label ${isCheckboxDisabled ? "is-locked" : ""}" ${titleAttr}>
          <input
            type="checkbox"
            class="habit-checkbox ${isCheckboxDisabled ? "is-locked" : ""}"
            data-action="toggle-daily-check"
            data-habit-id="${habitItem.habit_id}"
            ${isChecked ? "checked" : ""}
            ${isCheckboxDisabled ? "disabled" : ""}
            ${titleAttr}
          >
          <span class="habit-title-group">
            <span class="habit-name">${escapeHtml(habitItem.name)}</span>
            ${categoryBadgeHtml}
            ${scheduleBadgeHtml}
            ${restBadgeHtml}
            ${archivedBadgeHtml}
          </span>
        </label>
        <div class="habit-actions">
          ${linkButtonHtml}
          <button
            type="button"
            class="row-icon-btn ${hasAnyDetails ? "has-content" : ""}"
            data-action="toggle-details"
            data-habit-id="${habitItem.habit_id}"
            aria-expanded="${isExpanded}"
            aria-label="Edit note and link for ${escapeHtml(habitItem.name)}"
          >
            <span>Details</span>
          </button>
        </div>
      </div>
      ${notePreviewHtml}
      ${drawerHtml}
    </div>
  `;
}

function buildChecklistContentHtml(dayData, expandedHabitIds, lockMeta, isRestDayGroupOpen) {
  const dailyPercent = dayData.daily_progress_percent || 0;
  const fillClass =
    dailyPercent >= 100
      ? "progress-fill is-complete"
      : dailyPercent <= 0
      ? "progress-fill is-empty"
      : "progress-fill";

  if (!dayData.habits || dayData.habits.length === 0) {
    return `
      <section class="progress-strip" aria-label="Daily progress">
        <div class="progress-meta">
          <span id="daily-progress-count">0 of 0 scheduled completed</span>
          <strong id="daily-progress-percent">0%</strong>
        </div>
        <div class="progress-track">
          <div id="daily-progress-fill" class="progress-fill is-empty" style="width: 0%"></div>
        </div>
      </section>
      <section class="empty-banner">
        <p class="empty-banner-text">
          No habits configured for this date. Add a habit or load a starter preset.
        </p>
        <button type="button" class="btn-primary" data-action="open-presets-modal">
          Load Starter Preset
        </button>
      </section>
    `;
  }

  const scheduledHabits = dayData.habits.filter(
    (item) => item.is_scheduled !== false || item.completed
  );
  const restDayHabits = dayData.habits.filter(
    (item) => item.is_scheduled === false && !item.completed
  );

  const scheduledSectionHtml =
    scheduledHabits.length === 0
      ? `
        <section class="empty-banner">
          <p class="empty-banner-text">
            Rest day \u2014 no habits are scheduled for this weekday.
          </p>
        </section>
      `
      : `
        <section class="checklist-card" aria-label="Scheduled daily habit checklist">
          ${scheduledHabits
            .map((item) => buildSingleHabitRowHtml(item, expandedHabitIds, lockMeta, false))
            .join("")}
        </section>
      `;

  const hasExpandedRestHabit = restDayHabits.some((item) =>
    expandedHabitIds.has(item.habit_id)
  );
  const shouldOpenRestGroup = isRestDayGroupOpen || hasExpandedRestHabit;

  const restDaySectionHtml =
    restDayHabits.length > 0
      ? `
        <details class="rest-day-group" id="rest-day-details" ${shouldOpenRestGroup ? "open" : ""}>
          <summary class="rest-day-summary">
            <span>Rest Day \u2014 Not Scheduled (${restDayHabits.length})</span>
            <span class="rest-day-hint">Excluded from today's score; notes still editable</span>
          </summary>
          <div class="checklist-card rest-day-card">
            ${restDayHabits
              .map((item) => buildSingleHabitRowHtml(item, expandedHabitIds, lockMeta, true))
              .join("")}
          </div>
        </details>
      `
      : "";

  return `
    <section class="progress-strip" aria-label="Daily progress">
      <div class="progress-meta">
        <span id="daily-progress-count">${dayData.completed_count} of ${dayData.total_count} scheduled completed</span>
        <strong id="daily-progress-percent">${formatPercentValue(dailyPercent)}</strong>
      </div>
      <div class="progress-track">
        <div id="daily-progress-fill" class="${fillClass}" style="width: ${Math.min(100, dailyPercent)}%"></div>
      </div>
    </section>

    ${scheduledSectionHtml}
    ${restDaySectionHtml}
  `;
}

function buildWeeklyMatrixContentHtml(weekData, selectedDateIso, todayIso) {
  const weeklyPercent = weekData.weekly_progress_percent || 0;
  const fillClass =
    weeklyPercent >= 100
      ? "progress-fill is-complete"
      : weeklyPercent <= 0
      ? "progress-fill is-empty"
      : "progress-fill";

  const rangeLabel = `${formatShortDayMonth(weekData.start_date)} \u2013 ${formatShortDayMonth(weekData.end_date)}`;

  if (!weekData.habits || weekData.habits.length === 0) {
    return `
      <section class="progress-strip" aria-label="Weekly progress">
        <div class="progress-meta">
          <span>Weekly Progress (${rangeLabel})</span>
          <strong>0%</strong>
        </div>
        <div class="progress-track">
          <div class="progress-fill is-empty" style="width: 0%"></div>
        </div>
      </section>
      <section class="empty-banner">
        <p class="empty-banner-text">
          No active habits to display in the weekly matrix.
        </p>
        <button type="button" class="btn-primary" data-action="open-presets-modal">
          Load Starter Preset
        </button>
      </section>
    `;
  }

  const dayHeadersHtml = weekData.week_dates
    .map((isoDate, index) => {
      const dayNumber = parseLocalIsoDate(isoDate).getDate();
      const isSelectedCol = isoDate === selectedDateIso;
      return `
        <th scope="col" class="${isSelectedCol ? "is-selected-col" : ""}">
          ${WEEKDAY_LETTERS[index]}<br>${dayNumber}
        </th>
      `;
    })
    .join("");

  const bodyRowsHtml = weekData.habits
    .map((habitRow) => {
      const dayCellsHtml = habitRow.days
        .map((isCompleted, dayIndex) => {
          const cellDate = weekData.week_dates[dayIndex];
          const dayNum = parseLocalIsoDate(cellDate).getDate();
          const isScheduledCell = Array.isArray(habitRow.scheduled_mask)
            ? habitRow.scheduled_mask[dayIndex]
            : true;

          if (!isScheduledCell && !isCompleted) {
            return `
              <td class="col-day">
                <span class="matrix-day-label" aria-hidden="true">${WEEKDAY_LETTERS[dayIndex]} ${dayNum}</span>
                <span
                  class="matrix-rest-dash"
                  title="Rest day (not scheduled)"
                  aria-label="${escapeHtml(habitRow.name)} on ${cellDate}: rest day"
                >&mdash;</span>
              </td>
            `;
          }

          const cellLock = getLockMetadata(cellDate, todayIso);
          const lockAttrs = cellLock.isLocked
            ? `disabled title="${escapeHtml(cellLock.tooltip)}"`
            : "";
          const buttonClasses = ["matrix-toggle-btn"];
          if (isCompleted) {
            buttonClasses.push("is-checked");
          }
          if (cellLock.isLocked) {
            buttonClasses.push("is-locked");
          }

          return `
            <td class="col-day">
              <span class="matrix-day-label" aria-hidden="true">${WEEKDAY_LETTERS[dayIndex]} ${dayNum}</span>
              <button
                type="button"
                class="${buttonClasses.join(" ")}"
                data-action="toggle-matrix-cell"
                data-habit-id="${habitRow.habit_id}"
                data-date="${cellDate}"
                data-completed="${isCompleted}"
                aria-pressed="${isCompleted}"
                aria-label="${escapeHtml(habitRow.name)} on ${cellDate}: ${isCompleted ? "completed" : "not completed"}"
                ${lockAttrs}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M2.5 6.2L5 8.7L9.5 3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
            </td>
          `;
        })
        .join("");

      return `
        <tr>
          <td class="col-habit">
            <span class="habit-name">${escapeHtml(habitRow.name)}</span>
            <span class="matrix-mobile-stats">
              <span>${habitRow.ratio}</span>
              <strong>${formatPercentValue(habitRow.percent)}</strong>
            </span>
          </td>
          ${dayCellsHtml}
          <td class="col-ratio">${habitRow.ratio}</td>
          <td class="col-percent"><strong>${formatPercentValue(habitRow.percent)}</strong></td>
        </tr>
      `;
    })
    .join("");

  return `
    <section class="progress-strip" aria-label="Weekly progress">
      <div class="progress-meta">
        <span>Weekly Progress (${rangeLabel})</span>
        <strong>${formatPercentValue(weeklyPercent)}</strong>
      </div>
      <div class="progress-track">
        <div class="${fillClass}" style="width: ${Math.min(100, weeklyPercent)}%"></div>
      </div>
    </section>

    <section class="weekly-card" aria-label="Weekly habit matrix">
      <table class="weekly-table">
        <thead>
          <tr>
            <th scope="col" class="col-habit">Habit</th>
            ${dayHeadersHtml}
            <th scope="col">Due</th>
            <th scope="col" class="col-percent">%</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
        </tbody>
      </table>
    </section>
  `;
}

export function updateOptimisticDailyBar(completedCount, totalCount) {
  const countEl = document.getElementById("daily-progress-count");
  const percentEl = document.getElementById("daily-progress-percent");
  const fillEl = document.getElementById("daily-progress-fill");
  if (!countEl || !percentEl || !fillEl) {
    return;
  }
  const percentValue = totalCount > 0 ? Math.round((completedCount / totalCount) * 1000) / 10 : 0;
  countEl.textContent = `${completedCount} of ${totalCount} scheduled completed`;
  percentEl.textContent = formatPercentValue(percentValue);
  fillEl.style.width = `${Math.min(100, percentValue)}%`;
  fillEl.className =
    percentValue >= 100
      ? "progress-fill is-complete"
      : percentValue <= 0
      ? "progress-fill is-empty"
      : "progress-fill";
}

export function renderDayView(containerElement, viewContext, handlers) {
  const {
    selectedDate,
    subMode,
    dayData,
    weekData,
    expandedHabitIds,
    isRestDayGroupOpen,
  } = viewContext;

  const todayIso =
    dayData?.today_date || weekData?.today_date || getTodayIsoDate();
  const lockMeta = getLockMetadata(selectedDate, todayIso);

  const parsedSelected = parseLocalIsoDate(selectedDate);
  const parentMonthName = MONTH_NAMES[parsedSelected.getMonth()];

  const lockBadgeHtml = lockMeta.isLocked
    ? `
      <span class="lock-status-badge" title="${escapeHtml(lockMeta.tooltip)}. Notes and documentation links remain editable.">
        <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <rect x="2.5" y="6.2" width="9" height="6.3" rx="1.5" stroke="currentColor" stroke-width="1.4"/>
          <path d="M4.5 6.2V4.4C4.5 3.02 5.62 1.9 7 1.9C8.38 1.9 9.5 3.02 9.5 4.4V6.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <span>${escapeHtml(lockMeta.badgeLabel)} (notes editable)</span>
      </span>
    `
    : "";

  const weekStripHtml = buildWeekStripHtml(selectedDate, todayIso);
  const bodyHtml =
    subMode === "weekly"
      ? buildWeeklyMatrixContentHtml(weekData, selectedDate, todayIso)
      : buildChecklistContentHtml(dayData, expandedHabitIds, lockMeta, isRestDayGroupOpen);

  containerElement.innerHTML = `
    <header class="top-nav">
      <div class="top-nav-left">
        <button type="button" class="nav-pill nav-pill-back" data-action="back-to-month">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>${parentMonthName}</span>
        </button>
      </div>
      <div class="top-nav-right">
        <div class="segmented-control" role="tablist" aria-label="Day or week display mode">
          <button
            type="button"
            role="tab"
            aria-selected="${subMode === "checklist"}"
            class="segmented-btn ${subMode === "checklist" ? "is-active" : ""}"
            data-action="set-submode"
            data-mode="checklist"
          >
            Checklist
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="${subMode === "weekly"}"
            class="segmented-btn ${subMode === "weekly" ? "is-active" : ""}"
            data-action="set-submode"
            data-mode="weekly"
          >
            Weekly
          </button>
        </div>
        <button type="button" class="icon-pill icon-pill-accent" data-action="open-add-modal" aria-label="Add habit" title="Add habit">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M9 3.75V14.25M3.75 9H14.25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </header>

    ${weekStripHtml}

    <div class="day-heading-row">
      <h1 class="day-date-heading">${formatSelectedDateHeading(selectedDate)}</h1>
      ${lockBadgeHtml}
    </div>

    ${bodyHtml}
  `;

  const restDetailsEl = containerElement.querySelector("#rest-day-details");
  if (restDetailsEl && handlers.onToggleRestGroup) {
    restDetailsEl.addEventListener("toggle", () => {
      handlers.onToggleRestGroup(restDetailsEl.open);
    });
  }

  containerElement.onclick = (event) => {
    const actionTarget = event.target.closest("[data-action]");
    if (!actionTarget || actionTarget.tagName === "INPUT" || actionTarget.disabled) {
      return;
    }
    const actionName = actionTarget.dataset.action;

    if (actionName === "back-to-month") {
      handlers.onBackToMonth();
    } else if (actionName === "set-submode") {
      handlers.onChangeSubMode(actionTarget.dataset.mode);
    } else if (actionName === "select-week-date") {
      handlers.onSelectDate(actionTarget.dataset.date);
    } else if (actionName === "prev-week") {
      handlers.onSelectDate(addDaysToIsoDate(selectedDate, -7));
    } else if (actionName === "next-week") {
      handlers.onSelectDate(addDaysToIsoDate(selectedDate, 7));
    } else if (actionName === "toggle-details") {
      handlers.onToggleDetailsDrawer(Number(actionTarget.dataset.habitId));
    } else if (actionName === "toggle-matrix-cell") {
      const habitId = Number(actionTarget.dataset.habitId);
      const targetDate = actionTarget.dataset.date;
      const isCurrentlyCompleted = actionTarget.dataset.completed === "true";
      handlers.onToggleMatrixCell(habitId, targetDate, !isCurrentlyCompleted);
    } else if (actionName === "open-add-modal") {
      handlers.onOpenModal("manage");
    } else if (actionName === "open-presets-modal") {
      handlers.onOpenModal("presets");
    }
  };

  containerElement.onchange = (event) => {
    const checkbox = event.target.closest('[data-action="toggle-daily-check"]');
    if (!checkbox || checkbox.disabled) {
      return;
    }
    const habitId = Number(checkbox.dataset.habitId);
    const isNowChecked = checkbox.checked;
    handlers.onToggleDailyCheckbox(habitId, isNowChecked, checkbox);
  };

  containerElement.onsubmit = (event) => {
    const detailsForm = event.target.closest('[data-form="save-log-details"]');
    if (!detailsForm) {
      return;
    }
    event.preventDefault();
    const habitId = Number(detailsForm.dataset.habitId);
    const formData = new FormData(detailsForm);
    const noteValue = String(formData.get("note") || "").trim();
    const docLinkValue = String(formData.get("doc_link") || "").trim();
    handlers.onSaveLogDetails(habitId, noteValue, docLinkValue);
  };
}
