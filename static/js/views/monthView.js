import {
  MONTH_NAMES,
  WEEKDAY_LETTERS,
  formatPercentValue,
  getTodayIsoDate,
} from "../state.js";

export function renderMonthView(containerElement, monthData, handlers) {
  const todayIso = getTodayIsoDate();
  const { year, month } = monthData;
  const monthName = MONTH_NAMES[month - 1];

  const firstDayOffset = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((firstDayOffset + daysInMonth) / 7) * 7;
  const trailingEmptyCells = totalCells - (firstDayOffset + daysInMonth);

  const monthlyPercent = monthData.monthly_progress_percent || 0;
  const fillClass =
    monthlyPercent >= 100
      ? "progress-fill is-complete"
      : monthlyPercent <= 0
      ? "progress-fill is-empty"
      : "progress-fill";

  const weekdayHeadersHtml = WEEKDAY_LETTERS.map(
    (letter) => `<span class="month-weekday">${letter}</span>`
  ).join("");

  const gridCellsHtml = [];
  for (let i = 0; i < firstDayOffset; i += 1) {
    gridCellsHtml.push(`<div class="month-cell-empty" aria-hidden="true"></div>`);
  }

  const monthPadded = String(month).padStart(2, "0");
  for (let dayNumber = 1; dayNumber <= daysInMonth; dayNumber += 1) {
    const dayPadded = String(dayNumber).padStart(2, "0");
    const isoDate = `${year}-${monthPadded}-${dayPadded}`;
    const isToday = isoDate === todayIso;
    const daySummary = monthData.days[isoDate] || {
      completed: 0,
      total: 0,
      percent: 0,
      status: "none",
    };

    let dotClass = "status-dot";
    if (daySummary.status === "full") {
      dotClass = "status-dot is-full";
    } else if (daySummary.status === "partial") {
      dotClass = "status-dot is-partial";
    }

    const numberClass = isToday ? "month-day-number is-today" : "month-day-number";
    const ariaSummary =
      daySummary.total > 0
        ? `${dayNumber} ${monthName} ${year}, ${daySummary.completed} of ${daySummary.total} completed (${formatPercentValue(daySummary.percent)})`
        : `${dayNumber} ${monthName} ${year}, no habits logged`;

    gridCellsHtml.push(`
      <button
        type="button"
        class="month-day-btn"
        data-action="open-day"
        data-date="${isoDate}"
        aria-label="${ariaSummary}"
      >
        <span class="${numberClass}">${dayNumber}</span>
        <span class="${dotClass}" aria-hidden="true"></span>
      </button>
    `);
  }

  for (let i = 0; i < trailingEmptyCells; i += 1) {
    gridCellsHtml.push(`<div class="month-cell-empty" aria-hidden="true"></div>`);
  }

  const currentStreakLabel =
    monthData.current_streak === 1 ? "1 day" : `${monthData.current_streak} days`;
  const longestStreakLabel =
    monthData.longest_streak === 1 ? "1 day" : `${monthData.longest_streak} days`;

  containerElement.innerHTML = `
    <header class="top-nav">
      <div class="top-nav-left">
        <button type="button" class="nav-pill nav-pill-back" data-action="back-to-year">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>${year}</span>
        </button>
      </div>
      <div class="top-nav-right">
        <button type="button" class="icon-pill" data-action="prev-month" aria-label="Previous month">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <button type="button" class="icon-pill" data-action="next-month" aria-label="Next month">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <button type="button" class="icon-pill" data-action="open-presets-modal" aria-label="Manage habits and presets" title="Manage habits and presets">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M2.5 4.5H13.5M2.5 8H13.5M2.5 11.5H9.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
          </svg>
        </button>
        <button type="button" class="icon-pill icon-pill-accent" data-action="open-add-modal" aria-label="Add habit" title="Add habit">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M9 3.75V14.25M3.75 9H14.25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </header>

    <div class="view-header">
      <h1 class="page-heading">${monthName} ${year}</h1>
    </div>

    <section class="month-summary-row" aria-label="Monthly summary">
      <div class="summary-card">
        <div class="progress-meta">
          <span>Monthly Progress</span>
          <strong>${formatPercentValue(monthlyPercent)}</strong>
        </div>
        <div class="progress-track">
          <div class="${fillClass}" style="width: ${Math.min(100, monthlyPercent)}%"></div>
        </div>
      </div>
      <div class="summary-card">
        <div class="streak-stats">
          <div>
            <div class="streak-label">Current Streak</div>
            <div class="streak-primary">${currentStreakLabel}</div>
          </div>
          <div>
            <div class="streak-label">Longest</div>
            <div class="streak-primary">${longestStreakLabel}</div>
          </div>
        </div>
      </div>
    </section>

    <section class="month-calendar-card" aria-label="${monthName} ${year} calendar">
      <div class="month-weekdays" aria-hidden="true">${weekdayHeadersHtml}</div>
      <div class="month-grid">${gridCellsHtml.join("")}</div>
    </section>
  `;

  containerElement.onclick = (event) => {
    const actionTarget = event.target.closest("[data-action]");
    if (!actionTarget) {
      return;
    }
    const actionName = actionTarget.dataset.action;
    if (actionName === "back-to-year") {
      handlers.onBackToYear();
    } else if (actionName === "prev-month") {
      handlers.onStepMonth(-1);
    } else if (actionName === "next-month") {
      handlers.onStepMonth(1);
    } else if (actionName === "open-day") {
      handlers.onSelectDate(actionTarget.dataset.date);
    } else if (actionName === "open-add-modal") {
      handlers.onOpenModal("manage");
    } else if (actionName === "open-presets-modal") {
      handlers.onOpenModal("presets");
    }
  };
}
