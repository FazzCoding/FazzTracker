import {
  MONTH_NAMES,
  escapeHtml,
  formatPercentValue,
  formatRoutineGroupLabel,
  formatShortWeekdayDate,
} from "../state.js";

const HEATMAP_STATUS_LABELS = {
  done: "Completed",
  partial: "In Progress",
  skipped: "Excused Skip",
  missed: "Missed",
  rest: "Rest Day",
  future: "Upcoming",
};

const HEATMAP_ROW_LABELS = ["Mon", "", "Wed", "", "Fri", "", "Sun"];

function formatStreakDays(count) {
  const numeric = Number(count) || 0;
  return numeric === 1 ? "1 day" : `${numeric} days`;
}

function buildHeatmapTooltipText(cell, habitItem) {
  const dateLabel = formatShortWeekdayDate(cell.date);
  const statusLabel = HEATMAP_STATUS_LABELS[cell.status] || cell.status;
  const targetVal = Math.max(1, Number(habitItem.target_value) || 1);
  if (targetVal > 1 && (cell.status === "done" || cell.status === "partial")) {
    const unitSuffix = habitItem.target_unit ? ` ${habitItem.target_unit}` : "";
    return `${dateLabel} \u00B7 ${statusLabel} (${cell.progress_value}/${targetVal}${unitSuffix})`;
  }
  return `${dateLabel} \u00B7 ${statusLabel}`;
}

export function renderInsightsView(container, insightsData, context, handlers) {
  const year = Number(insightsData.year);
  const month = Number(insightsData.month);
  const monthLabel = `${MONTH_NAMES[month - 1] || ""} ${year}`;
  const summary = insightsData.summary || {};
  const weekdays = Array.isArray(insightsData.weekday_productivity)
    ? insightsData.weekday_productivity
    : [];
  const habits = Array.isArray(insightsData.habits) ? insightsData.habits : [];

  const hasMoodOrEnergy =
    summary.month_avg_mood !== null && summary.month_avg_mood !== undefined ||
    summary.month_avg_energy !== null && summary.month_avg_energy !== undefined;

  let selectedHabit = habits.find((item) => item.habit_id === context.selectedHabitId) || null;
  if (!selectedHabit && habits.length > 0) {
    selectedHabit = habits[0];
  }

  const checkinKpiHtml = hasMoodOrEnergy
    ? `
      <div class="insights-kpi-card insights-kpi-checkin">
        <span class="insights-kpi-label">Avg Mood &amp; Energy</span>
        <div class="insights-checkin-pair">
          <div class="insights-checkin-stat">
            <span class="insights-checkin-name">Mood</span>
            <strong class="insights-checkin-score">${
              summary.month_avg_mood !== null && summary.month_avg_mood !== undefined
                ? `${Number(summary.month_avg_mood).toFixed(1)}/5`
                : "\u2014"
            }</strong>
          </div>
          <div class="insights-checkin-stat">
            <span class="insights-checkin-name">Energy</span>
            <strong class="insights-checkin-score">${
              summary.month_avg_energy !== null && summary.month_avg_energy !== undefined
                ? `${Number(summary.month_avg_energy).toFixed(1)}/5`
                : "\u2014"
            }</strong>
          </div>
        </div>
        <span class="insights-kpi-sub">${escapeHtml(MONTH_NAMES[month - 1] || "")} check-ins</span>
      </div>
    `
    : "";

  const weekdayBarsHtml = weekdays
    .map((dayItem) => {
      const rate = Math.max(0, Math.min(100, Number(dayItem.completion_rate) || 0));
      const barHeight = dayItem.due > 0 && rate > 0 ? Math.max(8, Math.round(rate)) : 4;
      const barClasses = ["weekday-bar-fill"];
      if (dayItem.is_best) {
        barClasses.push("is-best");
      } else if (rate === 0) {
        barClasses.push("is-empty");
      }

      return `
        <div class="weekday-bar-col ${dayItem.is_best ? "is-best" : ""}">
          <span class="weekday-bar-pct">${formatPercentValue(rate)}</span>
          <div class="weekday-bar-track" title="${escapeHtml(
            `${dayItem.label}: ${dayItem.completed}/${dayItem.due} (${formatPercentValue(rate)})`
          )}">
            <div class="${barClasses.join(" ")}" style="height: ${barHeight}%"></div>
          </div>
          <span class="weekday-bar-label">${escapeHtml(dayItem.label)}</span>
          <span class="weekday-bar-ratio">${dayItem.completed}/${dayItem.due}</span>
        </div>
      `;
    })
    .join("");

  let heatmapSectionHtml = "";
  if (selectedHabit) {
    const habitOptionsHtml = habits
      .map(
        (habitItem) => `
          <option value="${habitItem.habit_id}" ${
          habitItem.habit_id === selectedHabit.habit_id ? "selected" : ""
        }>
            ${escapeHtml(habitItem.name)}${habitItem.is_archived ? " (Archived)" : ""}
          </option>
        `
      )
      .join("");

    const cells = Array.isArray(selectedHabit.heatmap) ? selectedHabit.heatmap : [];
    const heatmapCellsHtml = cells
      .map((cell) => {
        const tooltipText = buildHeatmapTooltipText(cell, selectedHabit);
        return `
          <button
            type="button"
            class="heatmap-cell is-${escapeHtml(cell.status)}"
            data-heatmap-tip="${escapeHtml(tooltipText)}"
            title="${escapeHtml(tooltipText)}"
            aria-label="${escapeHtml(tooltipText)}"
          ></button>
        `;
      })
      .join("");

    const rowLabelsHtml = HEATMAP_ROW_LABELS.map(
      (label) => `<span class="heatmap-row-label">${label}</span>`
    ).join("");

    heatmapSectionHtml = `
      <section class="insights-card" aria-label="12-week habit heatmap">
        <div class="insights-card-header">
          <div>
            <h2 class="insights-section-title">12-Week Consistency Heatmap</h2>
            <p class="insights-section-sub">Hover or focus any day cell to inspect status</p>
          </div>
          <div class="insights-habit-select-wrap">
            <label class="sr-only" for="insights-heatmap-select">Select habit for heatmap</label>
            <select id="insights-heatmap-select" class="text-input insights-habit-select">
              ${habitOptionsHtml}
            </select>
          </div>
        </div>

        <div class="heatmap-layout">
          <div class="heatmap-weekday-axis" aria-hidden="true">${rowLabelsHtml}</div>
          <div class="heatmap-scroll">
            <div class="heatmap-grid" role="grid" aria-label="12-week daily status grid for ${escapeHtml(selectedHabit.name)}">
              ${heatmapCellsHtml}
            </div>
          </div>
        </div>

        <div class="heatmap-footer">
          <div id="insights-heatmap-readout" class="heatmap-readout">
            ${escapeHtml(selectedHabit.name)} &middot; Current streak ${formatStreakDays(
              selectedHabit.current_streak
            )} (Best ${formatStreakDays(selectedHabit.longest_streak)})
          </div>
          <div class="heatmap-legend" aria-label="Heatmap status legend">
            <span class="heatmap-legend-item"><span class="heatmap-swatch is-done"></span>Done</span>
            <span class="heatmap-legend-item"><span class="heatmap-swatch is-partial"></span>Partial</span>
            <span class="heatmap-legend-item"><span class="heatmap-swatch is-skipped"></span>Skip</span>
            <span class="heatmap-legend-item"><span class="heatmap-swatch is-missed"></span>Missed</span>
            <span class="heatmap-legend-item"><span class="heatmap-swatch is-rest"></span>Rest</span>
          </div>
        </div>
      </section>
    `;
  }

  let breakdownBodyHtml = "";
  if (habits.length === 0) {
    breakdownBodyHtml = `
      <div class="empty-banner">
        <p class="empty-banner-text">No habit data recorded for ${escapeHtml(monthLabel)} yet.</p>
        <button type="button" class="btn-primary" data-insights-action="open-habits">
          Add or Load Habits
        </button>
      </div>
    `;
  } else {
    const habitRowsHtml = habits
      .map((habitItem) => {
        const isSelected = selectedHabit && habitItem.habit_id === selectedHabit.habit_id;
        const rate = Math.max(0, Math.min(100, Number(habitItem.completion_rate) || 0));
        const routineLabel = formatRoutineGroupLabel(habitItem.routine_group);
        const targetTag =
          habitItem.target_value > 1
            ? `<span class="category-tag counter-badge">${habitItem.target_value}${
                habitItem.target_unit ? ` ${escapeHtml(habitItem.target_unit)}` : "x"
              }</span>`
            : "";
        const categoryTag = habitItem.category
          ? `<span class="category-tag">${escapeHtml(habitItem.category)}</span>`
          : "";
        const archivedTag = habitItem.is_archived
          ? `<span class="category-tag archived-tag">Archived</span>`
          : "";
        const skippedText =
          habitItem.skipped > 0 ? ` \u00B7 ${habitItem.skipped} skipped` : "";

        return `
          <button
            type="button"
            class="insights-habit-row ${isSelected ? "is-selected" : ""}"
            data-insights-habit-id="${habitItem.habit_id}"
          >
            <div class="insights-habit-top">
              <div class="insights-habit-title-group">
                <span class="insights-habit-name">${escapeHtml(habitItem.name)}</span>
                <span class="category-tag routine-badge">${escapeHtml(routineLabel)}</span>
                ${targetTag}
                ${categoryTag}
                ${archivedTag}
              </div>
              <span class="insights-habit-rate">${formatPercentValue(rate)}</span>
            </div>
            <div class="progress-track insights-habit-track">
              <div class="progress-fill ${rate >= 100 ? "is-complete" : ""}" style="width: ${rate}%"></div>
            </div>
            <div class="insights-habit-meta">
              <span>${habitItem.completed}/${habitItem.due} completed${skippedText}</span>
              <span>Streak: <strong>${habitItem.current_streak}d</strong> &middot; Best ${habitItem.longest_streak}d</span>
            </div>
          </button>
        `;
      })
      .join("");

    breakdownBodyHtml = `
      <section class="insights-card" aria-label="Per-habit monthly breakdown">
        <div class="insights-card-header">
          <div>
            <h2 class="insights-section-title">Habit Breakdown &mdash; ${escapeHtml(monthLabel)}</h2>
            <p class="insights-section-sub">Select a habit to inspect its 12-week heatmap above</p>
          </div>
          <span class="insights-section-badge">${habits.length} habit${habits.length === 1 ? "" : "s"}</span>
        </div>
        <div class="insights-habit-list">${habitRowsHtml}</div>
      </section>
    `;
  }

  container.innerHTML = `
    <div class="top-nav">
      <div class="top-nav-left">
        <button type="button" class="icon-pill" data-insights-action="prev-month" aria-label="Previous month" title="Previous month">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <button type="button" class="icon-pill" data-insights-action="next-month" aria-label="Next month" title="Next month">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
      <div class="top-nav-right">
        <button type="button" class="nav-pill" data-insights-action="open-habits">
          Habits &amp; Presets
        </button>
      </div>
    </div>

    <div class="view-header">
      <h1 class="page-heading">Insights &amp; Statistics</h1>
      <p class="insights-subtitle">${escapeHtml(monthLabel)} overview &middot; trailing 90-day rhythm</p>
    </div>

    <section class="insights-kpi-grid ${hasMoodOrEnergy ? "has-checkin-kpi" : ""}" aria-label="Key habit metrics">
      <div class="insights-kpi-card">
        <span class="insights-kpi-label">Current Streak</span>
        <strong class="insights-kpi-value">${escapeHtml(formatStreakDays(summary.current_streak))}</strong>
        <span class="insights-kpi-sub">Active run</span>
      </div>
      <div class="insights-kpi-card">
        <span class="insights-kpi-label">Longest Streak</span>
        <strong class="insights-kpi-value">${escapeHtml(formatStreakDays(summary.longest_streak))}</strong>
        <span class="insights-kpi-sub">All-time record</span>
      </div>
      <div class="insights-kpi-card">
        <span class="insights-kpi-label">Month Rate</span>
        <strong class="insights-kpi-value">${formatPercentValue(summary.month_completion_rate)}</strong>
        <span class="insights-kpi-sub">${summary.total_completed_month || 0} this month &middot; ${summary.total_completed_all_time || 0} all-time</span>
      </div>
      <div class="insights-kpi-card">
        <span class="insights-kpi-label">Best Day</span>
        <strong class="insights-kpi-value ${summary.best_weekday ? "is-accent" : ""}">${escapeHtml(summary.best_weekday || "\u2014")}</strong>
        <span class="insights-kpi-sub">Strongest weekday (90d)</span>
      </div>
      ${checkinKpiHtml}
    </section>

    <div class="insights-sections-stack">
      <section class="insights-card" aria-label="Weekday productivity">
        <div class="insights-card-header">
          <div>
            <h2 class="insights-section-title">Most Productive Weekday</h2>
            <p class="insights-section-sub">Completion rate across the last 90 days</p>
          </div>
          ${
            summary.best_weekday
              ? `<span class="insights-best-pill">Strongest: ${escapeHtml(summary.best_weekday)}</span>`
              : ""
          }
        </div>
        <div class="weekday-bars-grid">${weekdayBarsHtml}</div>
      </section>

      ${heatmapSectionHtml}
      ${breakdownBodyHtml}
    </div>
  `;

  container.querySelector('[data-insights-action="prev-month"]')?.addEventListener("click", () => {
    handlers.onStepMonth(-1);
  });

  container.querySelector('[data-insights-action="next-month"]')?.addEventListener("click", () => {
    handlers.onStepMonth(1);
  });

  container.querySelectorAll('[data-insights-action="open-habits"]').forEach((btn) => {
    btn.addEventListener("click", () => handlers.onOpenHabitsModal());
  });

  const habitSelect = container.querySelector("#insights-heatmap-select");
  habitSelect?.addEventListener("change", (event) => {
    handlers.onSelectHabit(Number(event.target.value));
  });

  container.querySelectorAll("[data-insights-habit-id]").forEach((rowBtn) => {
    rowBtn.addEventListener("click", () => {
      handlers.onSelectHabit(Number(rowBtn.dataset.insightsHabitId));
    });
  });

  const readoutEl = container.querySelector("#insights-heatmap-readout");
  if (readoutEl) {
    const defaultText = readoutEl.textContent;
    const updateReadout = (cellEl) => {
      if (cellEl?.dataset?.heatmapTip) {
        readoutEl.textContent = cellEl.dataset.heatmapTip;
      }
    };
    const heatmapGrid = container.querySelector(".heatmap-grid");
    heatmapGrid?.addEventListener("mouseover", (event) => {
      const cell = event.target.closest(".heatmap-cell");
      if (cell) {
        updateReadout(cell);
      }
    });
    heatmapGrid?.addEventListener("focusin", (event) => {
      const cell = event.target.closest(".heatmap-cell");
      if (cell) {
        updateReadout(cell);
      }
    });
    heatmapGrid?.addEventListener("mouseleave", () => {
      readoutEl.textContent = defaultText;
    });
  }
}
