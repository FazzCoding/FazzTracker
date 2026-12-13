import {
  MONTH_NAMES,
  WEEKDAY_LETTERS,
  formatPercentValue,
  getTodayIsoDate,
} from "../state.js";

function buildMiniMonthHtml(year, monthNumber, monthSummary, dayStatuses, todayIso) {
  const firstDayOffset = new Date(year, monthNumber - 1, 1).getDay();
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const [todayYearStr, todayMonthStr] = todayIso.split("-");
  const isCurrentMonth =
    Number(todayYearStr) === year && Number(todayMonthStr) === monthNumber;

  const progressValue = monthSummary ? monthSummary.progress_percent : 0;
  let badgeModifier = "";
  if (progressValue >= 100) {
    badgeModifier = "is-full";
  } else if (progressValue > 0) {
    badgeModifier = "is-partial";
  }

  const weekdayHeadersHtml = WEEKDAY_LETTERS.map(
    (letter) => `<span class="mini-weekday">${letter}</span>`
  ).join("");

  const cellsHtml = [];
  for (let i = 0; i < firstDayOffset; i += 1) {
    cellsHtml.push(`<span class="mini-day" aria-hidden="true"></span>`);
  }

  const monthPadded = String(monthNumber).padStart(2, "0");
  for (let dayNumber = 1; dayNumber <= daysInMonth; dayNumber += 1) {
    const dayPadded = String(dayNumber).padStart(2, "0");
    const isoDate = `${year}-${monthPadded}-${dayPadded}`;
    const isToday = isoDate === todayIso;
    const dayStatus = dayStatuses[isoDate] || "none";

    const dayClasses = ["mini-day"];
    if (isToday) {
      dayClasses.push("is-today");
    } else if (dayStatus === "full") {
      dayClasses.push("is-full");
    } else if (dayStatus === "partial") {
      dayClasses.push("is-partial");
    }

    cellsHtml.push(`<span class="${dayClasses.join(" ")}">${dayNumber}</span>`);
  }

  const monthNameClass = isCurrentMonth
    ? "mini-month-name is-current-month"
    : "mini-month-name";

  return `
    <button
      type="button"
      class="mini-month-card"
      data-action="open-month"
      data-month="${monthNumber}"
      aria-label="Open ${MONTH_NAMES[monthNumber - 1]} ${year}, ${formatPercentValue(progressValue)} completed"
    >
      <div class="mini-month-header">
        <span class="${monthNameClass}">${MONTH_NAMES[monthNumber - 1]}</span>
        <span class="percent-badge ${badgeModifier}">${formatPercentValue(progressValue)}</span>
      </div>
      <div class="mini-weekdays" aria-hidden="true">${weekdayHeadersHtml}</div>
      <div class="mini-days-grid" aria-hidden="true">${cellsHtml.join("")}</div>
    </button>
  `;
}

export function renderYearView(containerElement, yearData, handlers) {
  const todayIso = getTodayIsoDate();
  const currentCalendarYear = Number(todayIso.split("-")[0]);
  const isCurrentYear = yearData.year === currentCalendarYear;

  const monthSummaryByNumber = {};
  for (const item of yearData.months) {
    monthSummaryByNumber[item.month] = item;
  }

  const annualPercent = yearData.yearly_progress_percent || 0;
  const fillClass =
    annualPercent >= 100
      ? "progress-fill is-complete"
      : annualPercent <= 0
      ? "progress-fill is-empty"
      : "progress-fill";

  const emptyStateHtml =
    yearData.active_habits_count === 0
      ? `
        <section class="empty-banner">
          <p class="empty-banner-text">
            No active habits configured yet. Add a custom habit or load a starter preset to begin tracking.
          </p>
          <button type="button" class="btn-primary" data-action="open-presets-modal">
            Load Starter Preset
          </button>
        </section>
      `
      : "";

  const monthCardsHtml = [];
  for (let monthNumber = 1; monthNumber <= 12; monthNumber += 1) {
    monthCardsHtml.push(
      buildMiniMonthHtml(
        yearData.year,
        monthNumber,
        monthSummaryByNumber[monthNumber],
        yearData.day_statuses || {},
        todayIso
      )
    );
  }

  containerElement.innerHTML = `
    <header class="top-nav">
      <div class="top-nav-left">
        <div class="year-switcher">
          <button type="button" class="icon-pill" data-action="prev-year" aria-label="Previous year">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
          <h1 class="year-heading ${isCurrentYear ? "is-current-year" : ""}">${yearData.year}</h1>
          <button type="button" class="icon-pill" data-action="next-year" aria-label="Next year">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>
      <div class="top-nav-right">
        <button type="button" class="nav-pill" data-action="open-manage-modal">
          Habits (${yearData.active_habits_count})
        </button>
        <button type="button" class="icon-pill icon-pill-accent" data-action="open-add-modal" aria-label="Add habit">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M9 3.75V14.25M3.75 9H14.25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </header>

    <section class="progress-strip" aria-label="Annual progress">
      <div class="progress-meta">
        <span>Annual Completion (${yearData.year})</span>
        <strong>${formatPercentValue(annualPercent)}</strong>
      </div>
      <div class="progress-track">
        <div class="${fillClass}" style="width: ${Math.min(100, annualPercent)}%"></div>
      </div>
    </section>

    ${emptyStateHtml}

    <section class="year-months-grid" aria-label="Months of ${yearData.year}">
      ${monthCardsHtml.join("")}
    </section>
  `;

  containerElement.onclick = (event) => {
    const actionTarget = event.target.closest("[data-action]");
    if (!actionTarget) {
      return;
    }
    const actionName = actionTarget.dataset.action;
    if (actionName === "prev-year") {
      handlers.onChangeYear(yearData.year - 1);
    } else if (actionName === "next-year") {
      handlers.onChangeYear(yearData.year + 1);
    } else if (actionName === "open-month") {
      handlers.onSelectMonth(Number(actionTarget.dataset.month));
    } else if (actionName === "open-add-modal" || actionName === "open-manage-modal") {
      handlers.onOpenModal("manage");
    } else if (actionName === "open-presets-modal") {
      handlers.onOpenModal("presets");
    }
  };
}
