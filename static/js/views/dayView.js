import {
  ALL_CATEGORIES_FILTER,
  ENERGY_OPTIONS,
  MOOD_OPTIONS,
  MONTH_NAMES,
  ROUTINE_GROUPS,
  SHORT_WEEKDAY_NAMES,
  WEEKDAY_LETTERS,
  addDaysToIsoDate,
  buildCategoryFilterModel,
  escapeHtml,
  formatPercentValue,
  formatRoutineGroupLabel,
  formatScheduleSummary,
  formatSelectedDateHeading,
  formatShortDayMonth,
  formatShortWeekdayDate,
  getTodayIsoDate,
  getWeekDatesForIso,
  normalizeSafeExternalUrl,
  parseLocalIsoDate,
} from "../state.js";

const DAY_COLUMN_WIDTH = 54;
const CHART_SVG_WIDTH = DAY_COLUMN_WIDTH * 7;
const CHART_SVG_HEIGHT = 112;
const CHART_TOP_Y = 16;
const CHART_MID_Y = 54;
const CHART_BOTTOM_Y = 92;
const CHART_PLOT_HEIGHT = CHART_BOTTOM_Y - CHART_TOP_Y;

function getLockMetadata(targetDateIso, todayIso, isUnrestricted) {
  if (isUnrestricted) {
    return {
      isLocked: false,
      badgeLabel: "",
      tooltip: "",
    };
  }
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

function roundToSingleDecimal(rawValue) {
  return Math.round(rawValue * 10) / 10;
}

export function buildDailyCheckinWidgetHtml(
  checkinData,
  targetDateIso,
  todayIso,
  isUnrestricted,
  isCompact = false
) {
  const isFutureLocked = !isUnrestricted && targetDateIso > todayIso;
  const currentMood = Number(checkinData?.mood) || null;
  const currentEnergy = Number(checkinData?.energy) || null;

  const selectedMoodMeta = MOOD_OPTIONS.find((opt) => opt.value === currentMood);
  const selectedEnergyMeta = ENERGY_OPTIONS.find((opt) => opt.value === currentEnergy);

  const buildRatingButtonsHtml = (options, fieldName, activeValue) =>
    options
      .map((option) => {
        const isSelected = activeValue === option.value;
        return `
          <button
            type="button"
            class="checkin-score-btn ${isSelected ? "is-selected" : ""}"
            data-checkin-action="set-score"
            data-checkin-field="${fieldName}"
            data-checkin-score="${option.value}"
            data-checkin-date="${targetDateIso}"
            aria-pressed="${isSelected}"
            title="${escapeHtml(`${fieldName === "mood" ? "Mood" : "Energy"} ${option.value}/5 (${option.hint})`)}"
            ${isFutureLocked ? "disabled" : ""}
          >
            ${option.label}
          </button>
        `;
      })
      .join("");

  const moodHintText = selectedMoodMeta
    ? `${selectedMoodMeta.value}/5 \u00B7 ${selectedMoodMeta.hint}`
    : "Not logged";
  const energyHintText = selectedEnergyMeta
    ? `${selectedEnergyMeta.value}/5 \u00B7 ${selectedEnergyMeta.hint}`
    : "Not logged";

  return `
    <section
      class="daily-checkin-card ${isCompact ? "is-compact" : ""}"
      aria-label="Daily mood and energy check-in"
    >
      <div class="daily-checkin-header">
        <span class="daily-checkin-title">Daily Check-in</span>
        ${
          isFutureLocked
            ? '<span class="daily-checkin-hint">Locked on future dates</span>'
            : '<span class="daily-checkin-hint">Tap score 1\u20135 (tap again to clear)</span>'
        }
      </div>
      <div class="daily-checkin-rows">
        <div class="daily-checkin-row">
          <div class="daily-checkin-label-col">
            <span class="daily-checkin-metric">Mood</span>
            <span class="daily-checkin-status">${escapeHtml(moodHintText)}</span>
          </div>
          <div class="daily-checkin-pills" role="group" aria-label="Mood rating 1 to 5">
            ${buildRatingButtonsHtml(MOOD_OPTIONS, "mood", currentMood)}
          </div>
        </div>
        <div class="daily-checkin-row">
          <div class="daily-checkin-label-col">
            <span class="daily-checkin-metric">Energy</span>
            <span class="daily-checkin-status">${escapeHtml(energyHintText)}</span>
          </div>
          <div class="daily-checkin-pills" role="group" aria-label="Energy rating 1 to 5">
            ${buildRatingButtonsHtml(ENERGY_OPTIONS, "energy", currentEnergy)}
          </div>
        </div>
      </div>
    </section>
  `;
}

export function recomputeWeekAnalytics(weekData) {
  if (!weekData || !Array.isArray(weekData.week_dates)) {
    return weekData;
  }

  const habitsList = Array.isArray(weekData.habits) ? weekData.habits : [];

  for (const habitRow of habitsList) {
    const targetVal = Math.max(1, Number(habitRow.target_value) || 1);
    const scheduledMask = Array.isArray(habitRow.scheduled_mask)
      ? habitRow.scheduled_mask
      : [true, true, true, true, true, true, true];
    const dailyFlags = Array.isArray(habitRow.days)
      ? habitRow.days
      : [false, false, false, false, false, false, false];
    if (!Array.isArray(habitRow.day_progress_values) || habitRow.day_progress_values.length !== 7) {
      habitRow.day_progress_values = dailyFlags.map((done) => (done ? targetVal : 0));
    }
    if (!Array.isArray(habitRow.day_skipped_flags) || habitRow.day_skipped_flags.length !== 7) {
      habitRow.day_skipped_flags = [false, false, false, false, false, false, false];
    }

    let scheduledCount = 0;
    let completedDays = 0;
    let extraUnscheduledCompleted = 0;

    for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
      const isDue = Boolean(scheduledMask[dayIndex]);
      const isSkipped = Boolean(habitRow.day_skipped_flags[dayIndex]);
      const isDone = isSkipped ? false : Boolean(dailyFlags[dayIndex]);
      dailyFlags[dayIndex] = isDone;

      if (isDue) {
        scheduledCount += 1;
      }
      if (isDone) {
        completedDays += 1;
        if (!isDue) {
          extraUnscheduledCompleted += 1;
        }
      }
    }

    const denominator = scheduledCount + extraUnscheduledCompleted;
    habitRow.completed_days = completedDays;
    habitRow.total_days = denominator;
    habitRow.ratio = `${completedDays}/${denominator}`;
    habitRow.percent =
      denominator > 0
        ? roundToSingleDecimal(Math.min(100, (completedDays / denominator) * 100))
        : 0;
  }

  let totalWeekDone = 0;
  let totalWeekDue = 0;
  const dailySummaries = [];

  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    let doneCount = 0;
    let dueCount = 0;

    for (const habitRow of habitsList) {
      const isDue = Array.isArray(habitRow.scheduled_mask)
        ? Boolean(habitRow.scheduled_mask[dayIndex])
        : true;
      const isDone = Array.isArray(habitRow.days)
        ? Boolean(habitRow.days[dayIndex])
        : false;

      if (isDue) {
        dueCount += 1;
        if (isDone) {
          doneCount += 1;
        }
      } else if (isDone) {
        dueCount += 1;
        doneCount += 1;
      }
    }

    totalWeekDone += doneCount;
    totalWeekDue += dueCount;

    const dayPercent =
      dueCount > 0
        ? roundToSingleDecimal(Math.min(100, (doneCount / dueCount) * 100))
        : 0;
    const status =
      dueCount <= 0 || doneCount <= 0
        ? "none"
        : doneCount >= dueCount
        ? "full"
        : "partial";

    dailySummaries.push({
      date: weekData.week_dates[dayIndex],
      completed: doneCount,
      total: dueCount,
      percent: dayPercent,
      status,
    });
  }

  weekData.daily_summaries = dailySummaries;
  weekData.weekly_completed_slots = totalWeekDone;
  weekData.weekly_total_slots = totalWeekDue;
  weekData.weekly_progress_percent =
    totalWeekDue > 0
      ? roundToSingleDecimal(Math.min(100, (totalWeekDone / totalWeekDue) * 100))
      : 0;

  return weekData;
}

function computeChartPoints(dailySummaries) {
  return dailySummaries.map((summary, dayIndex) => {
    const clampedPercent = Math.max(0, Math.min(100, Number(summary.percent) || 0));
    const centerX = dayIndex * DAY_COLUMN_WIDTH + DAY_COLUMN_WIDTH / 2;
    const centerY = roundToSingleDecimal(
      CHART_BOTTOM_Y - (clampedPercent / 100) * CHART_PLOT_HEIGHT
    );
    return {
      x: centerX,
      y: centerY,
      percent: clampedPercent,
      completed: summary.completed,
      total: summary.total,
      status: summary.status,
      date: summary.date,
    };
  });
}

function buildSmoothAreaPaths(points) {
  if (!points || points.length === 0) {
    return { linePath: "", areaPath: "" };
  }
  let linePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const currentPoint = points[i];
    const nextPoint = points[i + 1];
    const controlMidX = roundToSingleDecimal((currentPoint.x + nextPoint.x) / 2);
    linePath += ` C ${controlMidX} ${currentPoint.y}, ${controlMidX} ${nextPoint.y}, ${nextPoint.x} ${nextPoint.y}`;
  }
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  const areaPath = `${linePath} L ${lastPoint.x} ${CHART_BOTTOM_Y} L ${firstPoint.x} ${CHART_BOTTOM_Y} Z`;
  return { linePath, areaPath };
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

function buildCategoryFilterBarHtml(filterModel) {
  if (!filterModel?.shouldRenderBar) {
    return "";
  }

  const pillsHtml = filterModel.options
    .map((option) => {
      const isSelected = option.key === filterModel.activeFilterKey;
      return `
        <button
          type="button"
          class="category-filter-pill ${isSelected ? "is-active" : ""}"
          data-action="select-category-filter"
          data-filter-key="${escapeHtml(option.key)}"
          aria-pressed="${isSelected}"
        >
          <span>${escapeHtml(option.label)}</span>
          <span class="category-filter-count">${option.count}</span>
        </button>
      `;
    })
    .join("");

  const activeResetHtml =
    filterModel.activeFilterKey !== ALL_CATEGORIES_FILTER
      ? `
        <div class="category-filter-status">
          <span>Filtered by <strong>${escapeHtml(filterModel.activeCategoryLabel)}</strong></span>
          <button
            type="button"
            class="category-reset-link"
            data-action="select-category-filter"
            data-filter-key="${ALL_CATEGORIES_FILTER}"
          >
            Reset to All
          </button>
        </div>
      `
      : "";

  return `
    <section class="category-filter-section" aria-label="Filter habits by category">
      <div class="category-filter-scroll">
        ${pillsHtml}
      </div>
      ${activeResetHtml}
    </section>
  `;
}

function buildSingleHabitRowHtml(
  habitItem,
  expandedHabitIds,
  lockMeta,
  isRestDayRow,
  isUnrestricted,
  unrestrictedLabel,
  activeFocusHabitId,
  skipQuotaContext
) {
  const isSkipped = Boolean(habitItem.is_skipped);
  const isChecked = !isSkipped && Boolean(habitItem.completed);
  const targetVal = Math.max(1, Number(habitItem.target_value) || 1);
  const isCounterHabit = targetVal > 1;
  const progressVal = isSkipped
    ? 0
    : Math.max(0, Number(habitItem.progress_value) || (isChecked ? targetVal : 0));
  const unitSuffix = habitItem.target_unit ? ` ${habitItem.target_unit}` : "";

  const isExpanded = expandedHabitIds.has(habitItem.habit_id);
  const hasNote = Boolean(habitItem.note);
  const safeExternalUrl = normalizeSafeExternalUrl(habitItem.doc_link);
  const hasDocLink = Boolean(safeExternalUrl);
  const hasAnyDetails = hasNote || Boolean(habitItem.doc_link);

  const isCheckboxDisabled = isUnrestricted ? false : lockMeta.isLocked || isRestDayRow;
  const checkboxTooltip = isUnrestricted
    ? isRestDayRow
      ? `Rest day \u2014 ${unrestrictedLabel}`
      : ""
    : lockMeta.isLocked
    ? lockMeta.tooltip
    : isRestDayRow
    ? "Rest day \u2014 not scheduled today"
    : "";

  const itemClasses = ["habit-item"];
  if (isChecked) {
    itemClasses.push("is-completed");
  }
  if (isSkipped) {
    itemClasses.push("is-skipped");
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
  const skippedBadgeHtml = isSkipped
    ? `<span class="skipped-status-badge" title="Excused skip: preserves streak without inflating completion score">Skipped</span>`
    : "";
  const archivedBadgeHtml =
    habitItem.is_archived || !habitItem.is_active
      ? `<span class="category-tag archived-tag">Archived</span>`
      : "";

  let counterControlsHtml = "";
  if (isCounterHabit && !isSkipped) {
    const pillStateClass = isChecked
      ? "is-target-met"
      : progressVal > 0
      ? "is-in-progress"
      : "";
    const isMinusDisabled = isCheckboxDisabled || progressVal <= 0;
    counterControlsHtml = `
      <div class="counter-stepper-group" role="group" aria-label="Progress counter for ${escapeHtml(habitItem.name)}">
        <button
          type="button"
          class="counter-step-btn"
          data-action="step-habit-counter"
          data-habit-id="${habitItem.habit_id}"
          data-delta="-1"
          aria-label="Decrease ${escapeHtml(habitItem.name)}"
          ${isMinusDisabled ? "disabled" : ""}
        >
          &minus;
        </button>
        <span class="counter-progress-pill ${pillStateClass}">
          ${progressVal}/${targetVal}${escapeHtml(unitSuffix)}
        </span>
        <button
          type="button"
          class="counter-step-btn"
          data-action="step-habit-counter"
          data-habit-id="${habitItem.habit_id}"
          data-delta="1"
          aria-label="Increase ${escapeHtml(habitItem.name)}"
          ${isCheckboxDisabled ? "disabled" : ""}
        >
          +
        </button>
      </div>
    `;
  } else if (isCounterHabit && isSkipped) {
    counterControlsHtml = `
      <span class="counter-progress-pill is-skipped-pill">0/${targetVal}${escapeHtml(unitSuffix)}</span>
    `;
  }

  const canShowFocusBtn =
    !isRestDayRow &&
    !isChecked &&
    !isSkipped &&
    !habitItem.is_archived &&
    habitItem.is_active !== false;
  const isFocusActive = activeFocusHabitId === habitItem.habit_id;

  const focusButtonHtml = canShowFocusBtn
    ? `
      <button
        type="button"
        class="row-icon-btn row-focus-btn ${isFocusActive ? "is-timer-active" : ""}"
        data-action="start-focus-timer"
        data-habit-id="${habitItem.habit_id}"
        data-habit-name="${escapeHtml(habitItem.name)}"
        title="Start Focus Timer for ${escapeHtml(habitItem.name)}"
        aria-label="Start Focus Timer for ${escapeHtml(habitItem.name)}"
      >
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M2.8 2L10 6L2.8 10V2Z" fill="currentColor"/>
        </svg>
        <span>Focus</span>
      </button>
    `
    : "";

  let skipButtonHtml = "";
  if (!isRestDayRow && !habitItem.is_archived && habitItem.is_active !== false) {
    const { skipsRemaining, skipsLimit, dateAlreadyHasSkip } = skipQuotaContext;
    const isQuotaExhaustedForNewDate =
      !isSkipped && !dateAlreadyHasSkip && skipsRemaining <= 0;
    const isSkipBtnDisabled = isCheckboxDisabled || isQuotaExhaustedForNewDate;

    let skipTooltip = isSkipped
      ? "Clear excused skip"
      : `Excused Skip (Streak Freeze \u2014 ${skipsRemaining}/${skipsLimit} dates left this month)`;
    if (isCheckboxDisabled && checkboxTooltip) {
      skipTooltip = checkboxTooltip;
    } else if (isQuotaExhaustedForNewDate) {
      skipTooltip = `Monthly streak freeze limit used (${skipsLimit}/${skipsLimit} dates this month)`;
    }

    skipButtonHtml = `
      <button
        type="button"
        class="row-icon-btn row-skip-btn ${isSkipped ? "is-active-skip" : ""}"
        data-action="toggle-skip-habit"
        data-habit-id="${habitItem.habit_id}"
        data-currently-skipped="${isSkipped}"
        title="${escapeHtml(skipTooltip)}"
        aria-pressed="${isSkipped}"
        ${isSkipBtnDisabled ? "disabled" : ""}
      >
        <span>${isSkipped ? "Unskip" : "Skip"}</span>
      </button>
    `;
  }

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
            ${skippedBadgeHtml}
            ${categoryBadgeHtml}
            ${scheduleBadgeHtml}
            ${restBadgeHtml}
            ${archivedBadgeHtml}
          </span>
        </label>
        <div class="habit-actions">
          ${counterControlsHtml}
          ${focusButtonHtml}
          ${skipButtonHtml}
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

function buildChecklistContentHtml(
  dayData,
  selectedDateIso,
  todayIso,
  expandedHabitIds,
  lockMeta,
  isRestDayGroupOpen,
  isUnrestricted,
  unrestrictedLabel,
  unrestrictedRoleName,
  filterModel,
  activeFocusHabitId
) {
  const dailyPercent = dayData?.daily_progress_percent || 0;
  const fillClass =
    dailyPercent >= 100
      ? "progress-fill is-complete"
      : dailyPercent <= 0
      ? "progress-fill is-empty"
      : "progress-fill";

  const skipsLimit = Number(dayData?.skips_limit_month) || 2;
  const skipsUsed = Number(dayData?.skips_used_month) || 0;
  const skipsRemaining = Math.max(0, skipsLimit - skipsUsed);

  const checkinWidgetHtml = buildDailyCheckinWidgetHtml(
    dayData?.checkin,
    selectedDateIso,
    todayIso,
    isUnrestricted,
    false
  );

  if (!dayData?.habits || dayData.habits.length === 0) {
    return `
      <section class="progress-strip" aria-label="Daily progress">
        <div class="progress-meta">
          <span id="daily-progress-count">0 of 0 scheduled completed</span>
          <span class="progress-meta-right">
            <span class="freeze-quota-pill">Freezes: ${skipsRemaining}/${skipsLimit} left</span>
            <strong id="daily-progress-percent">0%</strong>
          </span>
        </div>
        <div class="progress-track">
          <div id="daily-progress-fill" class="progress-fill is-empty" style="width: 0%"></div>
        </div>
      </section>
      ${checkinWidgetHtml}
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

  const dateAlreadyHasSkip = dayData.habits.some((item) => Boolean(item.is_skipped));
  const skipQuotaContext = {
    skipsRemaining,
    skipsLimit,
    dateAlreadyHasSkip,
  };

  const visibleHabits = dayData.habits.filter(filterModel.matchesHabit);
  const scheduledHabits = visibleHabits.filter(
    (item) =>
      item.is_scheduled !== false ||
      item.completed ||
      item.is_skipped ||
      (Number(item.progress_value) || 0) > 0
  );
  const restDayHabits = visibleHabits.filter(
    (item) =>
      item.is_scheduled === false &&
      !item.completed &&
      !item.is_skipped &&
      (Number(item.progress_value) || 0) <= 0
  );

  const isCategoryFiltered = filterModel.activeFilterKey !== ALL_CATEGORIES_FILTER;
  const emptyScheduledHtml = isCategoryFiltered
    ? `
      <section class="empty-banner">
        <p class="empty-banner-text">
          No scheduled habits in "${escapeHtml(filterModel.activeCategoryLabel)}" for this date.
        </p>
        <button
          type="button"
          class="btn-secondary"
          data-action="select-category-filter"
          data-filter-key="${ALL_CATEGORIES_FILTER}"
        >
          Show All Categories
        </button>
      </section>
    `
    : `
      <section class="empty-banner">
        <p class="empty-banner-text">
          Rest day \u2014 no habits are scheduled for this weekday.
        </p>
      </section>
    `;

  let scheduledSectionHtml = "";
  if (scheduledHabits.length === 0) {
    scheduledSectionHtml = emptyScheduledHtml;
  } else {
    const routineBlocksHtml = ROUTINE_GROUPS.map((group) => {
      const groupItems = scheduledHabits.filter(
        (item) => (item.routine_group || "anytime") === group.key
      );
      if (groupItems.length === 0) {
        return "";
      }
      const groupCompletedCount = groupItems.filter(
        (item) => item.completed && !item.is_skipped
      ).length;

      return `
        <section class="routine-group-block" aria-label="${escapeHtml(group.label)} routine">
          <div class="routine-group-header">
            <span class="routine-group-title">${escapeHtml(group.label)}</span>
            <span class="routine-group-count">${groupCompletedCount}/${groupItems.length}</span>
          </div>
          <div class="checklist-card">
            ${groupItems
              .map((item) =>
                buildSingleHabitRowHtml(
                  item,
                  expandedHabitIds,
                  lockMeta,
                  false,
                  isUnrestricted,
                  unrestrictedLabel,
                  activeFocusHabitId,
                  skipQuotaContext
                )
              )
              .join("")}
          </div>
        </section>
      `;
    })
      .filter(Boolean)
      .join("");

    scheduledSectionHtml = `<div class="routine-groups-stack">${routineBlocksHtml}</div>`;
  }

  const hasExpandedRestHabit = restDayHabits.some((item) =>
    expandedHabitIds.has(item.habit_id)
  );
  const shouldOpenRestGroup = isRestDayGroupOpen || hasExpandedRestHabit;
  const restDayHintText = isUnrestricted
    ? `Excluded unless checked; unlocked in ${unrestrictedRoleName}`
    : "Excluded from today's score; notes still editable";

  const restDaySectionHtml =
    restDayHabits.length > 0
      ? `
        <details class="rest-day-group" id="rest-day-details" ${shouldOpenRestGroup ? "open" : ""}>
          <summary class="rest-day-summary">
            <span>Rest Day \u2014 Not Scheduled (${restDayHabits.length})</span>
            <span class="rest-day-hint">${restDayHintText}</span>
          </summary>
          <div class="checklist-card rest-day-card">
            ${restDayHabits
              .map((item) =>
                buildSingleHabitRowHtml(
                  item,
                  expandedHabitIds,
                  lockMeta,
                  true,
                  isUnrestricted,
                  unrestrictedLabel,
                  activeFocusHabitId,
                  skipQuotaContext
                )
              )
              .join("")}
          </div>
        </details>
      `
      : "";

  return `
    <section class="progress-strip" aria-label="Daily progress">
      <div class="progress-meta">
        <span id="daily-progress-count">${dayData.completed_count} of ${dayData.total_count} scheduled completed</span>
        <span class="progress-meta-right">
          <span class="freeze-quota-pill" title="Up to ${skipsLimit} calendar dates per month can use Excused Skip without breaking your streak">
            Freezes: ${skipsRemaining}/${skipsLimit} left
          </span>
          <strong id="daily-progress-percent">${formatPercentValue(dailyPercent)}</strong>
        </span>
      </div>
      <div class="progress-track">
        <div id="daily-progress-fill" class="${fillClass}" style="width: ${Math.min(100, dailyPercent)}%"></div>
      </div>
    </section>

    ${checkinWidgetHtml}
    ${buildCategoryFilterBarHtml(filterModel)}
    ${scheduledSectionHtml}
    ${restDaySectionHtml}
  `;
}

function buildWeeklyMatrixContentHtml(
  weekData,
  selectedDateIso,
  todayIso,
  isUnrestricted,
  unrestrictedLabel,
  filterModel
) {
  if (!weekData || !weekData.habits || weekData.habits.length === 0) {
    const emptyRangeLabel = weekData
      ? `${formatShortDayMonth(weekData.start_date)} \u2013 ${formatShortDayMonth(weekData.end_date)}`
      : "";
    return `
      <section class="empty-banner">
        <p class="empty-banner-text">
          No active habits to display for ${escapeHtml(emptyRangeLabel || "this week")}.
        </p>
        <button type="button" class="btn-primary" data-action="open-presets-modal">
          Load Starter Preset
        </button>
      </section>
    `;
  }

  recomputeWeekAnalytics(weekData);

  const weeklyPercent = weekData.weekly_progress_percent || 0;
  const rangeLabel = `${formatShortDayMonth(weekData.start_date)} \u2013 ${formatShortDayMonth(weekData.end_date)}`;
  const points = computeChartPoints(weekData.daily_summaries);
  const { linePath, areaPath } = buildSmoothAreaPaths(points);

  const selectedDayIndex = weekData.week_dates.indexOf(selectedDateIso);
  const selectedPoint = selectedDayIndex >= 0 ? points[selectedDayIndex] : null;
  const selectedGuideHtml = selectedPoint
    ? `<line
         id="weekly-svg-selected-guide"
         x1="${selectedPoint.x}"
         y1="${CHART_TOP_Y}"
         x2="${selectedPoint.x}"
         y2="${CHART_BOTTOM_Y}"
         class="chart-selected-guide"
       />`
    : "";

  const chartNodesHtml = points
    .map((point, dayIndex) => {
      const isoDate = weekData.week_dates[dayIndex];
      const isSelected = isoDate === selectedDateIso;
      const isToday = isoDate === todayIso;
      const labelDate = formatShortWeekdayDate(isoDate);
      const labelPercent = formatPercentValue(point.percent);
      const labelCounts = `${point.completed}/${point.total} habits`;

      const nodeClasses = ["weekly-chart-node"];
      if (isSelected) {
        nodeClasses.push("is-selected");
      }
      if (isToday) {
        nodeClasses.push("is-today");
      }

      return `
        <g
          class="${nodeClasses.join(" ")}"
          tabindex="0"
          role="button"
          data-action="select-week-date"
          data-date="${isoDate}"
          data-chart-node="${dayIndex}"
          data-node-x="${point.x}"
          data-label-date="${escapeHtml(labelDate)}"
          data-label-percent="${escapeHtml(labelPercent)}"
          data-label-counts="${escapeHtml(labelCounts)}"
          aria-label="${escapeHtml(`${labelDate}: ${labelPercent}, ${point.completed} of ${point.total} habits completed`)}"
        >
          <circle class="chart-node-hit" cx="${point.x}" cy="${point.y}" r="17" />
          <circle class="chart-node-halo" cx="${point.x}" cy="${point.y}" r="8" />
          <circle class="chart-node-dot" cx="${point.x}" cy="${point.y}" r="4.5" />
        </g>
      `;
    })
    .join("");

  const dailyPercentStripHtml = weekData.daily_summaries
    .map((summary, dayIndex) => {
      const isoDate = weekData.week_dates[dayIndex];
      const isSelected = isoDate === selectedDateIso;
      const isToday = isoDate === todayIso;
      const pillClasses = ["weekly-day-pct-btn"];
      if (summary.status === "full") {
        pillClasses.push("is-full");
      } else if (summary.status === "partial") {
        pillClasses.push("is-partial");
      }
      if (isSelected) {
        pillClasses.push("is-selected");
      }
      if (isToday) {
        pillClasses.push("is-today");
      }

      return `
        <button
          type="button"
          class="${pillClasses.join(" ")}"
          data-action="select-week-date"
          data-date="${isoDate}"
          data-weekly-day-percent="${dayIndex}"
          title="${escapeHtml(`${formatShortWeekdayDate(isoDate)}: ${summary.completed}/${summary.total} habits`)}"
        >
          ${formatPercentValue(summary.percent)}
        </button>
      `;
    })
    .join("");

  const dayHeadersHtml = weekData.week_dates
    .map((isoDate, dayIndex) => {
      const parsedDate = parseLocalIsoDate(isoDate);
      const dayNumber = parsedDate.getDate();
      const shortWeekday = SHORT_WEEKDAY_NAMES[dayIndex];
      const isSelectedCol = isoDate === selectedDateIso;
      const isTodayCol = isoDate === todayIso;

      const thClasses = ["col-day"];
      if (isSelectedCol) {
        thClasses.push("is-selected-col");
      }
      if (isTodayCol) {
        thClasses.push("is-today-col");
      }

      const btnClasses = ["matrix-col-header-btn"];
      if (isSelectedCol) {
        btnClasses.push("is-selected");
      }
      if (isTodayCol) {
        btnClasses.push("is-today");
      }

      return `
        <th scope="col" class="${thClasses.join(" ")}">
          <button
            type="button"
            class="${btnClasses.join(" ")}"
            data-action="select-week-date"
            data-date="${isoDate}"
            aria-label="Focus ${escapeHtml(formatSelectedDateHeading(isoDate))}"
          >
            <span class="matrix-col-weekday">${shortWeekday}</span>
            <span class="matrix-col-daynum">${dayNumber}</span>
          </button>
        </th>
      `;
    })
    .join("");

  const visibleWeekHabits = weekData.habits.filter(filterModel.matchesHabit);

  const bodyRowsHtml = visibleWeekHabits
    .map((habitRow) => {
      const targetVal = Math.max(1, Number(habitRow.target_value) || 1);
      const routineLabel = formatRoutineGroupLabel(habitRow.routine_group);
      const routineTagHtml =
        habitRow.routine_group && habitRow.routine_group !== "anytime"
          ? `<span class="category-tag matrix-schedule-tag">${escapeHtml(routineLabel)}</span>`
          : "";
      const categoryTagHtml = habitRow.category
        ? `<span class="category-tag matrix-schedule-tag">${escapeHtml(habitRow.category)}</span>`
        : "";
      const targetTagHtml =
        targetVal > 1
          ? `<span class="category-tag matrix-schedule-tag">${targetVal}${habitRow.target_unit ? ` ${escapeHtml(habitRow.target_unit)}` : ""}</span>`
          : "";
      const scheduleSummary = formatScheduleSummary(habitRow.schedule_days);
      const nonDailyTagHtml =
        scheduleSummary !== "Every day"
          ? `<span class="category-tag matrix-schedule-tag">${escapeHtml(scheduleSummary)}</span>`
          : "";

      const dayCellsHtml = habitRow.days
        .map((rawCompleted, dayIndex) => {
          const isSkippedCell = Array.isArray(habitRow.day_skipped_flags)
            ? Boolean(habitRow.day_skipped_flags[dayIndex])
            : false;
          const isCompleted = !isSkippedCell && Boolean(rawCompleted);
          const progressVal = Array.isArray(habitRow.day_progress_values)
            ? Number(habitRow.day_progress_values[dayIndex]) || 0
            : isCompleted
            ? targetVal
            : 0;
          const isPartialCounter =
            !isCompleted && !isSkippedCell && targetVal > 1 && progressVal > 0;

          const cellDate = weekData.week_dates[dayIndex];
          const isTodayCell = cellDate === todayIso;
          const isSelectedCell = cellDate === selectedDateIso;
          const isScheduledCell = Array.isArray(habitRow.scheduled_mask)
            ? Boolean(habitRow.scheduled_mask[dayIndex])
            : true;

          const tdClasses = ["col-day"];
          if (isTodayCell) {
            tdClasses.push("is-today-col");
          }
          if (isSelectedCell) {
            tdClasses.push("is-selected-col");
          }

          if (
            !isScheduledCell &&
            !isCompleted &&
            !isSkippedCell &&
            !isPartialCounter &&
            !isUnrestricted
          ) {
            return `
              <td class="${tdClasses.join(" ")}">
                <span
                  class="matrix-rest-dash"
                  title="Rest day (not scheduled)"
                  aria-label="${escapeHtml(habitRow.name)} on ${cellDate}: rest day"
                >&mdash;</span>
              </td>
            `;
          }

          const cellLock = getLockMetadata(cellDate, todayIso, isUnrestricted);
          const isRestToggle = !isScheduledCell;
          const buttonClasses = ["matrix-toggle-btn"];
          if (isCompleted) {
            buttonClasses.push("is-checked");
          }
          if (isSkippedCell) {
            buttonClasses.push("is-skipped");
          }
          if (isPartialCounter) {
            buttonClasses.push("is-partial-counter");
          }
          if (isRestToggle) {
            buttonClasses.push("is-rest-slot");
          }
          if (cellLock.isLocked) {
            buttonClasses.push("is-locked");
          }

          let tooltipText = "";
          if (cellLock.isLocked) {
            tooltipText = cellLock.tooltip;
          } else if (isSkippedCell) {
            tooltipText = "Excused skip (click to clear)";
          } else if (isPartialCounter) {
            tooltipText = `${progressVal}/${targetVal}${habitRow.target_unit ? ` ${habitRow.target_unit}` : ""} (click to complete)`;
          } else if (isRestToggle && isUnrestricted) {
            tooltipText = `Rest day (${unrestrictedLabel} \u2014 click to toggle)`;
          }
          const lockAndTitleAttrs = [
            cellLock.isLocked ? "disabled" : "",
            tooltipText ? `title="${escapeHtml(tooltipText)}"` : "",
          ]
            .filter(Boolean)
            .join(" ");

          const ariaStatus = isSkippedCell
            ? "skipped"
            : isCompleted
            ? "completed"
            : isPartialCounter
            ? `${progressVal} of ${targetVal}`
            : "not completed";

          return `
            <td class="${tdClasses.join(" ")}">
              <button
                type="button"
                class="${buttonClasses.join(" ")}"
                data-action="toggle-matrix-cell"
                data-matrix-cell="${habitRow.habit_id}:${cellDate}"
                data-habit-id="${habitRow.habit_id}"
                data-date="${cellDate}"
                data-habit-name="${escapeHtml(habitRow.name)}"
                data-completed="${isCompleted}"
                data-skipped="${isSkippedCell}"
                aria-pressed="${isCompleted}"
                aria-label="${escapeHtml(habitRow.name)} on ${cellDate}: ${ariaStatus}"
                ${lockAndTitleAttrs}
              >
                <span class="matrix-skip-label" aria-hidden="true">Skip</span>
                <span class="matrix-counter-label" aria-hidden="true">${progressVal}/${targetVal}</span>
                <span class="matrix-rest-indicator" aria-hidden="true">&mdash;</span>
                <svg class="matrix-check-icon" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M2.5 6.2L5 8.7L9.5 3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
            </td>
          `;
        })
        .join("");

      return `
        <tr data-weekly-habit-row="${habitRow.habit_id}">
          <td class="col-habit">
            <div class="matrix-habit-cell">
              <span class="habit-name">${escapeHtml(habitRow.name)}</span>
              ${routineTagHtml}
              ${categoryTagHtml}
              ${targetTagHtml}
              ${nonDailyTagHtml}
            </div>
          </td>
          <td class="col-count" data-habit-count="${habitRow.habit_id}">${habitRow.completed_days}</td>
          ${dayCellsHtml}
          <td class="col-progress">
            <div class="matrix-progress-cell">
              <div class="matrix-row-bar-track" aria-hidden="true">
                <div
                  class="matrix-row-bar-fill"
                  data-habit-bar="${habitRow.habit_id}"
                  style="width: ${Math.min(100, habitRow.percent)}%"
                ></div>
              </div>
              <span class="matrix-row-fraction" data-habit-fraction="${habitRow.habit_id}">${escapeHtml(habitRow.ratio)}</span>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    ${buildCategoryFilterBarHtml(filterModel)}
    <section class="weekly-analytics-card" aria-label="Weekly trend and habit matrix">
      <div class="weekly-analytics-scroll">
        <div class="weekly-analytics-inner">
          <div class="weekly-chart-grid">
            <div class="weekly-chart-meta">
              <div class="weekly-chart-title">Weekly Completion Trend</div>
              <div class="weekly-chart-range">${escapeHtml(rangeLabel)}</div>
              <div class="weekly-chart-hint">Hover or focus nodes for daily details</div>
            </div>

            <div class="weekly-chart-yaxis" aria-hidden="true">
              <span>100%</span>
              <span>50%</span>
              <span>0%</span>
            </div>

            <div class="weekly-svg-column">
              <div class="weekly-svg-stage" id="weekly-svg-stage">
                <div
                  id="weekly-chart-tooltip"
                  class="weekly-chart-tooltip"
                  role="status"
                  aria-live="polite"
                  hidden
                ></div>
                <svg
                  class="weekly-area-svg"
                  viewBox="0 0 ${CHART_SVG_WIDTH} ${CHART_SVG_HEIGHT}"
                  width="${CHART_SVG_WIDTH}"
                  height="${CHART_SVG_HEIGHT}"
                  role="img"
                  aria-label="7-day daily completion percentage area chart"
                >
                  <defs>
                    <linearGradient id="weekly-area-gradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.30" />
                      <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02" />
                    </linearGradient>
                  </defs>
                  <line x1="0" y1="${CHART_TOP_Y}" x2="${CHART_SVG_WIDTH}" y2="${CHART_TOP_Y}" class="chart-grid-line" />
                  <line x1="0" y1="${CHART_MID_Y}" x2="${CHART_SVG_WIDTH}" y2="${CHART_MID_Y}" class="chart-grid-line" />
                  <line x1="0" y1="${CHART_BOTTOM_Y}" x2="${CHART_SVG_WIDTH}" y2="${CHART_BOTTOM_Y}" class="chart-grid-line chart-grid-baseline" />
                  ${selectedGuideHtml}
                  <path id="weekly-svg-area" class="chart-area-path" d="${areaPath}" fill="url(#weekly-area-gradient)" />
                  <path id="weekly-svg-line" class="chart-line-path" d="${linePath}" fill="none" />
                  ${chartNodesHtml}
                </svg>
              </div>
              <div class="weekly-daily-pct-strip" aria-label="Daily completion percentages">
                ${dailyPercentStripHtml}
              </div>
            </div>

            <div class="weekly-chart-summary">
              <span class="weekly-summary-label">Week Total</span>
              <strong id="weekly-chart-overall-percent" class="weekly-summary-badge">${formatPercentValue(weeklyPercent)}</strong>
              <span id="weekly-chart-overall-fraction" class="weekly-summary-sub">${weekData.weekly_completed_slots || 0}/${weekData.weekly_total_slots || 0} completed</span>
            </div>
          </div>

          <table class="weekly-table">
            <colgroup>
              <col class="col-width-habit">
              <col class="col-width-count">
              <col class="col-width-day">
              <col class="col-width-day">
              <col class="col-width-day">
              <col class="col-width-day">
              <col class="col-width-day">
              <col class="col-width-day">
              <col class="col-width-day">
              <col class="col-width-progress">
            </colgroup>
            <thead>
              <tr>
                <th scope="col" class="col-habit">Habit</th>
                <th scope="col" class="col-count">Count</th>
                ${dayHeadersHtml}
                <th scope="col" class="col-progress">
                  <div class="matrix-progress-header">
                    <span>Progress</span>
                    <strong id="weekly-table-overall-percent" class="matrix-overall-pct">${formatPercentValue(weeklyPercent)}</strong>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              ${bodyRowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

function showTooltipForChartNode(stageElement, tooltipElement, nodeElement) {
  if (!stageElement || !tooltipElement || !nodeElement) {
    return;
  }
  const dayIndex = nodeElement.dataset.chartNode;
  const centerX = Number(nodeElement.dataset.nodeX) || 189;
  const clampedLeft = Math.max(68, Math.min(CHART_SVG_WIDTH - 68, centerX));

  const dateText = nodeElement.dataset.labelDate || "";
  const percentText = nodeElement.dataset.labelPercent || "0%";
  const countsText = nodeElement.dataset.labelCounts || "0/0 habits";

  tooltipElement.innerHTML = `
    <span class="chart-tooltip-date">${escapeHtml(dateText)}</span>
    <strong class="chart-tooltip-pct">${escapeHtml(percentText)}</strong>
    <span class="chart-tooltip-counts">${escapeHtml(countsText)}</span>
  `;
  tooltipElement.style.left = `${clampedLeft}px`;
  tooltipElement.dataset.activeDayIndex = String(dayIndex);
  tooltipElement.hidden = false;

  stageElement.querySelectorAll("[data-chart-node]").forEach((candidate) => {
    candidate.classList.toggle("is-active-tooltip", candidate === nodeElement);
  });
}

function hideChartTooltip(stageElement, tooltipElement) {
  if (!tooltipElement) {
    return;
  }
  tooltipElement.hidden = true;
  delete tooltipElement.dataset.activeDayIndex;
  stageElement?.querySelectorAll(".is-active-tooltip").forEach((node) => {
    node.classList.remove("is-active-tooltip");
  });
}

export function patchWeeklyAnalyticsDom(containerElement, weekData) {
  if (!containerElement || !weekData || !Array.isArray(weekData.daily_summaries)) {
    return;
  }

  const points = computeChartPoints(weekData.daily_summaries);
  const { linePath, areaPath } = buildSmoothAreaPaths(points);

  const linePathEl = containerElement.querySelector("#weekly-svg-line");
  const areaPathEl = containerElement.querySelector("#weekly-svg-area");
  if (linePathEl) {
    linePathEl.setAttribute("d", linePath);
  }
  if (areaPathEl) {
    areaPathEl.setAttribute("d", areaPath);
  }

  points.forEach((point, dayIndex) => {
    const isoDate = weekData.week_dates[dayIndex];
    const labelDate = formatShortWeekdayDate(isoDate);
    const labelPercent = formatPercentValue(point.percent);
    const labelCounts = `${point.completed}/${point.total} habits`;

    const nodeGroup = containerElement.querySelector(`[data-chart-node="${dayIndex}"]`);
    if (nodeGroup) {
      nodeGroup.dataset.labelPercent = labelPercent;
      nodeGroup.dataset.labelCounts = labelCounts;
      nodeGroup.setAttribute(
        "aria-label",
        `${labelDate}: ${labelPercent}, ${point.completed} of ${point.total} habits completed`
      );
      nodeGroup.querySelectorAll("circle").forEach((circleEl) => {
        circleEl.setAttribute("cy", String(point.y));
      });
    }

    const dayPctBtn = containerElement.querySelector(`[data-weekly-day-percent="${dayIndex}"]`);
    if (dayPctBtn) {
      dayPctBtn.textContent = labelPercent;
      dayPctBtn.title = `${labelDate}: ${point.completed}/${point.total} habits`;
      dayPctBtn.classList.toggle("is-full", point.status === "full");
      dayPctBtn.classList.toggle("is-partial", point.status === "partial");
    }
  });

  const stageEl = containerElement.querySelector("#weekly-svg-stage");
  const tooltipEl = containerElement.querySelector("#weekly-chart-tooltip");
  if (stageEl && tooltipEl && !tooltipEl.hidden && tooltipEl.dataset.activeDayIndex !== undefined) {
    const activeNode = stageEl.querySelector(
      `[data-chart-node="${tooltipEl.dataset.activeDayIndex}"]`
    );
    if (activeNode) {
      showTooltipForChartNode(stageEl, tooltipEl, activeNode);
    }
  }

  const overallPercentFormatted = formatPercentValue(weekData.weekly_progress_percent || 0);
  const chartOverallPctEl = containerElement.querySelector("#weekly-chart-overall-percent");
  const chartOverallFracEl = containerElement.querySelector("#weekly-chart-overall-fraction");
  const tableOverallPctEl = containerElement.querySelector("#weekly-table-overall-percent");

  if (chartOverallPctEl) {
    chartOverallPctEl.textContent = overallPercentFormatted;
  }
  if (chartOverallFracEl) {
    chartOverallFracEl.textContent = `${weekData.weekly_completed_slots || 0}/${weekData.weekly_total_slots || 0} completed`;
  }
  if (tableOverallPctEl) {
    tableOverallPctEl.textContent = overallPercentFormatted;
  }

  for (const habitRow of weekData.habits) {
    const targetVal = Math.max(1, Number(habitRow.target_value) || 1);
    const countCell = containerElement.querySelector(`[data-habit-count="${habitRow.habit_id}"]`);
    if (countCell) {
      countCell.textContent = String(habitRow.completed_days);
    }

    const progressBarFill = containerElement.querySelector(
      `[data-habit-bar="${habitRow.habit_id}"]`
    );
    if (progressBarFill) {
      progressBarFill.style.width = `${Math.min(100, habitRow.percent)}%`;
    }

    const fractionSpan = containerElement.querySelector(
      `[data-habit-fraction="${habitRow.habit_id}"]`
    );
    if (fractionSpan) {
      fractionSpan.textContent = habitRow.ratio;
    }

    weekData.week_dates.forEach((cellDate, dayIndex) => {
      const cellButton = containerElement.querySelector(
        `[data-matrix-cell="${habitRow.habit_id}:${cellDate}"]`
      );
      if (!cellButton) {
        return;
      }
      const isSkipped = Array.isArray(habitRow.day_skipped_flags)
        ? Boolean(habitRow.day_skipped_flags[dayIndex])
        : false;
      const isCompleted = !isSkipped && Boolean(habitRow.days[dayIndex]);
      const progressVal = Array.isArray(habitRow.day_progress_values)
        ? Number(habitRow.day_progress_values[dayIndex]) || 0
        : isCompleted
        ? targetVal
        : 0;
      const isPartialCounter =
        !isCompleted && !isSkipped && targetVal > 1 && progressVal > 0;

      cellButton.classList.toggle("is-checked", isCompleted);
      cellButton.classList.toggle("is-skipped", isSkipped);
      cellButton.classList.toggle("is-partial-counter", isPartialCounter);
      cellButton.dataset.completed = String(isCompleted);
      cellButton.dataset.skipped = String(isSkipped);
      cellButton.setAttribute("aria-pressed", String(isCompleted));

      const counterLabelEl = cellButton.querySelector(".matrix-counter-label");
      if (counterLabelEl) {
        counterLabelEl.textContent = `${progressVal}/${targetVal}`;
      }

      const ariaStatus = isSkipped
        ? "skipped"
        : isCompleted
        ? "completed"
        : isPartialCounter
        ? `${progressVal} of ${targetVal}`
        : "not completed";
      cellButton.setAttribute("aria-label", `${habitRow.name} on ${cellDate}: ${ariaStatus}`);
    });
  }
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
    selectedCategoryFilter = ALL_CATEGORIES_FILTER,
    activeFocusHabitId = null,
    isAdmin = false,
    isDemo = false,
  } = viewContext;

  const isUnrestricted = Boolean(isAdmin || isDemo);
  const unrestrictedLabel = isAdmin ? "Admin unrestricted" : "Demo sandbox";
  const unrestrictedRoleName = isAdmin ? "Admin mode" : "Demo Sandbox";

  const todayIso =
    dayData?.today_date || weekData?.today_date || getTodayIsoDate();
  const lockMeta = getLockMetadata(selectedDate, todayIso, isUnrestricted);

  const filterSourceHabits =
    subMode === "weekly" ? weekData?.habits : dayData?.habits;
  const filterModel = buildCategoryFilterModel(
    filterSourceHabits,
    selectedCategoryFilter
  );

  const parsedSelected = parseLocalIsoDate(selectedDate);
  const parentMonthName = MONTH_NAMES[parsedSelected.getMonth()];

  let statusBadgeHtml = "";
  if (isAdmin) {
    statusBadgeHtml = `
      <span class="admin-unrestricted-pill" title="Admin account: checkboxes are unlocked across past, today, future, and rest days.">
        Admin &mdash; Unrestricted
      </span>
    `;
  } else if (isDemo) {
    statusBadgeHtml = `
      <span class="demo-unrestricted-pill" title="Demo Sandbox: checkboxes are unlocked across past, today, future, and rest days.">
        Demo Sandbox &mdash; Unrestricted
      </span>
    `;
  } else if (lockMeta.isLocked) {
    statusBadgeHtml = `
      <span class="lock-status-badge" title="${escapeHtml(lockMeta.tooltip)}. Notes and documentation links remain editable.">
        <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <rect x="2.5" y="6.2" width="9" height="6.3" rx="1.5" stroke="currentColor" stroke-width="1.4"/>
          <path d="M4.5 6.2V4.4C4.5 3.02 5.62 1.9 7 1.9C8.38 1.9 9.5 3.02 9.5 4.4V6.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <span>${escapeHtml(lockMeta.badgeLabel)} (notes editable)</span>
      </span>
    `;
  }

  const weekStripHtml = buildWeekStripHtml(selectedDate, todayIso);
  const bodyHtml =
    subMode === "weekly"
      ? buildWeeklyMatrixContentHtml(
          weekData,
          selectedDate,
          todayIso,
          isUnrestricted,
          unrestrictedLabel,
          filterModel
        )
      : buildChecklistContentHtml(
          dayData,
          selectedDate,
          todayIso,
          expandedHabitIds,
          lockMeta,
          isRestDayGroupOpen,
          isUnrestricted,
          unrestrictedLabel,
          unrestrictedRoleName,
          filterModel,
          activeFocusHabitId
        );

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
        <button type="button" class="icon-pill icon-pill-accent" data-action="open-add-modal" aria-label="Add habit" title="Habits and presets">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M9 3.75V14.25M3.75 9H14.25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </header>

    ${weekStripHtml}

    <div class="day-heading-row">
      <h1 class="day-date-heading">${formatSelectedDateHeading(selectedDate)}</h1>
      ${statusBadgeHtml}
    </div>

    ${bodyHtml}
  `;

  const restDetailsEl = containerElement.querySelector("#rest-day-details");
  if (restDetailsEl && handlers.onToggleRestGroup) {
    restDetailsEl.addEventListener("toggle", () => {
      handlers.onToggleRestGroup(restDetailsEl.open);
    });
  }

  const svgStageEl = containerElement.querySelector("#weekly-svg-stage");
  const tooltipEl = containerElement.querySelector("#weekly-chart-tooltip");
  if (svgStageEl && tooltipEl) {
    svgStageEl.addEventListener("pointerover", (event) => {
      const chartNode = event.target.closest("[data-chart-node]");
      if (chartNode) {
        showTooltipForChartNode(svgStageEl, tooltipEl, chartNode);
      }
    });
    svgStageEl.addEventListener("pointerleave", () => {
      hideChartTooltip(svgStageEl, tooltipEl);
    });
    svgStageEl.addEventListener("focusin", (event) => {
      const chartNode = event.target.closest("[data-chart-node]");
      if (chartNode) {
        showTooltipForChartNode(svgStageEl, tooltipEl, chartNode);
      }
    });
    svgStageEl.addEventListener("focusout", (event) => {
      if (!svgStageEl.contains(event.relatedTarget)) {
        hideChartTooltip(svgStageEl, tooltipEl);
      }
    });
  }

  containerElement.onkeydown = (event) => {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    const chartNode = event.target.closest("g[data-chart-node][data-action='select-week-date']");
    if (!chartNode) {
      return;
    }
    event.preventDefault();
    handlers.onSelectDate(chartNode.dataset.date);
  };

  containerElement.onclick = (event) => {
    const checkinBtn = event.target.closest("[data-checkin-action='set-score']");
    if (checkinBtn && !checkinBtn.disabled) {
      const fieldName = checkinBtn.dataset.checkinField;
      const clickedScore = Number(checkinBtn.dataset.checkinScore);
      const targetDate = checkinBtn.dataset.checkinDate;
      handlers.onSelectCheckinScore(targetDate, fieldName, clickedScore);
      return;
    }

    const actionTarget = event.target.closest("[data-action]");
    if (!actionTarget || actionTarget.tagName === "INPUT" || actionTarget.disabled) {
      return;
    }
    const actionName = actionTarget.dataset.action;

    if (actionName === "back-to-month") {
      handlers.onBackToMonth();
    } else if (actionName === "select-category-filter") {
      handlers.onSelectCategoryFilter(actionTarget.dataset.filterKey);
    } else if (actionName === "start-focus-timer") {
      handlers.onStartFocusTimer(
        Number(actionTarget.dataset.habitId),
        actionTarget.dataset.habitName,
        selectedDate
      );
    } else if (actionName === "step-habit-counter") {
      handlers.onStepHabitCounter(
        Number(actionTarget.dataset.habitId),
        Number(actionTarget.dataset.delta)
      );
    } else if (actionName === "toggle-skip-habit") {
      const isCurrentlySkipped = actionTarget.dataset.currentlySkipped === "true";
      handlers.onToggleSkipHabit(
        Number(actionTarget.dataset.habitId),
        !isCurrentlySkipped
      );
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
      const isCurrentlySkipped = actionTarget.dataset.skipped === "true";
      handlers.onToggleMatrixCell(
        habitId,
        targetDate,
        isCurrentlySkipped ? false : !isCurrentlyCompleted,
        isCurrentlySkipped
      );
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
