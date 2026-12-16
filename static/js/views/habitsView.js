import {
  ROUTINE_GROUPS,
  escapeHtml,
  formatRoutineGroupLabel,
  formatScheduleSummary,
} from "../state.js";

export function renderHabitsView(container, context, handlers) {
  const allHabits = Array.isArray(context.habits) ? context.habits : [];
  const presetsCatalog = Array.isArray(context.presetsCatalog) ? context.presetsCatalog : [];
  const activeFilter = context.routineFilter || "all";
  const confirmDeleteId = context.confirmDeleteHabitId ?? null;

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

  const filterOptions = [
    { key: "all", label: "All", count: activeHabits.length },
    ...ROUTINE_GROUPS.map((group) => ({
      key: group.key,
      label: group.label,
      count: (activeByRoutine.get(group.key) || []).length,
    })),
  ];

  const filterPillsHtml = filterOptions
    .map((option) => {
      const isSelected = option.key === activeFilter;
      return `
        <button
          type="button"
          class="habits-filter-pill ${isSelected ? "is-active" : ""}"
          data-habits-action="filter-routine"
          data-routine="${option.key}"
          aria-pressed="${isSelected}"
        >
          <span>${escapeHtml(option.label)}</span>
          <span class="habits-filter-count">${option.count}</span>
        </button>
      `;
    })
    .join("");

  const visibleActiveHabits =
    activeFilter === "all"
      ? activeHabits
      : activeHabits.filter((habit) => (habit.routine_group || "anytime") === activeFilter);

  let activeListHtml = "";
  if (activeHabits.length === 0) {
    activeListHtml = `
      <div class="habits-empty-state">
        <p>No active habits yet. Create a custom habit or load a starter preset below.</p>
        <button type="button" class="btn-primary" data-habits-action="new-habit">
          + New Habit
        </button>
      </div>
    `;
  } else if (visibleActiveHabits.length === 0) {
    activeListHtml = `
      <div class="habits-empty-state">
        <p>No active habits in ${escapeHtml(formatRoutineGroupLabel(activeFilter))}.</p>
        <button
          type="button"
          class="btn-secondary"
          data-habits-action="filter-routine"
          data-routine="all"
        >
          Show All Habits
        </button>
      </div>
    `;
  } else {
    activeListHtml = `
      <div class="habits-flat-list" role="list" aria-label="Active habits">
        ${visibleActiveHabits
          .map((habit) => {
            const routineKey = habit.routine_group || "anytime";
            const routineSiblings = activeByRoutine.get(routineKey) || [habit];
            const indexInRoutine = routineSiblings.findIndex((item) => item.id === habit.id);
            const isFirstInRoutine = indexInRoutine <= 0;
            const isLastInRoutine = indexInRoutine >= routineSiblings.length - 1;

            const routineLabel = formatRoutineGroupLabel(routineKey);
            const routineTag = `<span class="habits-meta-pill is-routine">${escapeHtml(routineLabel)}</span>`;
            const categoryTag = habit.category
              ? `<span class="habits-meta-pill">${escapeHtml(habit.category)}</span>`
              : "";
            const targetVal = Math.max(1, Number(habit.target_value) || 1);
            const counterTag =
              targetVal > 1
                ? `<span class="habits-meta-pill is-counter">${targetVal}${
                    habit.target_unit ? ` ${escapeHtml(habit.target_unit)}` : "x"
                  }</span>`
                : "";
            const scheduleTag = `<span class="habits-meta-pill">${escapeHtml(
              formatScheduleSummary(habit.schedule_days)
            )}</span>`;

            return `
              <div class="habits-row" role="listitem">
                <div class="habits-row-main">
                  <span class="habits-row-name">${escapeHtml(habit.name)}</span>
                  <div class="habits-row-tags">
                    ${routineTag}
                    ${counterTag}
                    ${categoryTag}
                    ${scheduleTag}
                  </div>
                </div>
                <div class="habits-row-actions">
                  <div
                    class="habit-reorder-btns"
                    role="group"
                    aria-label="Reorder ${escapeHtml(habit.name)} within ${escapeHtml(routineLabel)}"
                  >
                    <button
                      type="button"
                      class="btn-reorder-arrow"
                      data-habits-action="move-habit"
                      data-habit-id="${habit.id}"
                      data-direction="-1"
                      title="${isFirstInRoutine ? `First in ${escapeHtml(routineLabel)}` : "Move up"}"
                      aria-label="Move ${escapeHtml(habit.name)} up"
                      ${isFirstInRoutine ? "disabled" : ""}
                    >&uarr;</button>
                    <button
                      type="button"
                      class="btn-reorder-arrow"
                      data-habits-action="move-habit"
                      data-habit-id="${habit.id}"
                      data-direction="1"
                      title="${isLastInRoutine ? `Last in ${escapeHtml(routineLabel)}` : "Move down"}"
                      aria-label="Move ${escapeHtml(habit.name)} down"
                      ${isLastInRoutine ? "disabled" : ""}
                    >&darr;</button>
                  </div>
                  <button
                    type="button"
                    class="habits-row-btn"
                    data-habits-action="edit-habit"
                    data-habit-id="${habit.id}"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    class="habits-row-btn"
                    data-habits-action="archive-habit"
                    data-habit-id="${habit.id}"
                  >
                    Archive
                  </button>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  const presetsHtml = presetsCatalog
    .map(
      (preset) => `
        <div class="habits-preset-item">
          <div class="habits-preset-info">
            <div class="habits-preset-title">${escapeHtml(preset.title)}</div>
            <div class="habits-preset-summary">${escapeHtml(preset.summary)}</div>
          </div>
          <button
            type="button"
            class="btn-secondary habits-preset-btn"
            data-habits-action="apply-preset"
            data-preset="${preset.key}"
          >
            Load
          </button>
        </div>
      `
    )
    .join("");

  const isArchivedOpen = archivedHabits.some((item) => item.id === confirmDeleteId);
  const archivedRowsHtml =
    archivedHabits.length === 0
      ? `<div class="habits-archived-empty">No archived habits.</div>`
      : archivedHabits
          .map((habit) => {
            const isConfirming = confirmDeleteId === habit.id;
            const archivedMeta = habit.archived_at
              ? `Archived ${habit.archived_at}`
              : "Archived";

            const actionsHtml = isConfirming
              ? `
                <button
                  type="button"
                  class="btn-danger-ghost"
                  data-habits-action="confirm-delete"
                  data-habit-id="${habit.id}"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  class="habits-row-btn"
                  data-habits-action="cancel-delete"
                >
                  Cancel
                </button>
              `
              : `
                <button
                  type="button"
                  class="habits-row-btn"
                  data-habits-action="restore-habit"
                  data-habit-id="${habit.id}"
                >
                  Restore
                </button>
                <button
                  type="button"
                  class="btn-danger-ghost"
                  data-habits-action="prompt-delete"
                  data-habit-id="${habit.id}"
                >
                  Delete
                </button>
              `;

            return `
              <div class="habits-row is-archived-row">
                <div class="habits-row-main">
                  <span class="habits-row-name">${escapeHtml(habit.name)}</span>
                  <span class="habits-archived-meta">${escapeHtml(archivedMeta)}</span>
                </div>
                <div class="habits-row-actions">
                  ${actionsHtml}
                </div>
              </div>
            `;
          })
          .join("");

  container.innerHTML = `
    <header class="habits-page-header">
      <div class="habits-header-copy">
        <h1 class="page-heading">Habits &amp; Presets</h1>
        <p class="habits-summary-meta">
          <span>${activeHabits.length} active</span>
          <span aria-hidden="true">&middot;</span>
          <span>${archivedHabits.length} archived</span>
        </p>
      </div>
      <button type="button" class="btn-primary habits-new-btn" data-habits-action="new-habit">
        + New Habit
      </button>
    </header>

    <div class="habits-routine-filters" role="group" aria-label="Filter habits by routine">
      ${filterPillsHtml}
    </div>

    <section class="habits-section" aria-label="Active habits">
      ${activeListHtml}
    </section>

    <section id="habits-presets-section" class="habits-section habits-presets-section" aria-label="Starter presets">
      <div class="habits-section-header">
        <h2 class="habits-section-title">Quick Presets</h2>
        <span class="habits-section-sub">One-click starter bundles (duplicates skipped)</span>
      </div>
      <div class="habits-presets-grid">
        ${presetsHtml}
      </div>
    </section>

    <section class="habits-section" aria-label="Archived habits">
      <details class="habits-archived-details" ${isArchivedOpen ? "open" : ""}>
        <summary class="habits-archived-summary">
          <span class="habits-section-title">Archived Habits</span>
          <span class="habits-archived-count">${archivedHabits.length}</span>
        </summary>
        <div class="habits-flat-list habits-archived-list">
          ${archivedRowsHtml}
        </div>
      </details>
    </section>
  `;

  container.onclick = (event) => {
    const actionBtn = event.target.closest("[data-habits-action]");
    if (!actionBtn || actionBtn.disabled) {
      return;
    }
    const action = actionBtn.dataset.habitsAction;

    if (action === "new-habit") {
      handlers.onNewHabit();
    } else if (action === "filter-routine") {
      handlers.onSelectRoutineFilter(actionBtn.dataset.routine || "all");
    } else if (action === "move-habit") {
      handlers.onMoveHabit(
        Number(actionBtn.dataset.habitId),
        Number(actionBtn.dataset.direction),
        actionBtn
      );
    } else if (action === "edit-habit") {
      handlers.onEditHabit(Number(actionBtn.dataset.habitId));
    } else if (action === "archive-habit") {
      handlers.onArchiveHabit(Number(actionBtn.dataset.habitId));
    } else if (action === "restore-habit") {
      handlers.onRestoreHabit(Number(actionBtn.dataset.habitId));
    } else if (action === "prompt-delete") {
      handlers.onPromptDeleteHabit(Number(actionBtn.dataset.habitId));
    } else if (action === "cancel-delete") {
      handlers.onCancelDeleteHabit();
    } else if (action === "confirm-delete") {
      handlers.onConfirmDeleteHabit(Number(actionBtn.dataset.habitId));
    } else if (action === "apply-preset") {
      handlers.onApplyPreset(actionBtn.dataset.preset);
    }
  };
}
