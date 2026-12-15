import { escapeHtml, formatShortDayMonth, getTodayIsoDate } from "./state.js";

const PRESET_MINUTES = [15, 25, 45];
const MIN_CUSTOM_MINUTES = 1;
const MAX_CUSTOM_MINUTES = 240;

let widgetContainer = null;
let timerCallbacks = {
  canCompleteHabit: () => ({ canComplete: true, lockReason: "" }),
  onMarkHabitComplete: async () => false,
  onStateChange: () => {},
};

let intervalId = null;
let sharedAudioContext = null;

const timerState = {
  isOpen: false,
  habitId: null,
  habitName: "",
  targetDateIso: "",
  durationMinutes: 25,
  totalSeconds: 25 * 60,
  remainingSeconds: 25 * 60,
  targetEndTimeMs: null,
  isRunning: false,
  isFinished: false,
  isMarkedComplete: false,
  isSubmittingComplete: false,
  isMuted: false,
};

function formatMinutesSeconds(totalSeconds) {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function calculateProgressPercent() {
  if (timerState.totalSeconds <= 0) {
    return 100;
  }
  const elapsed = Math.max(0, timerState.totalSeconds - timerState.remainingSeconds);
  return Math.min(100, Math.round((elapsed / timerState.totalSeconds) * 1000) / 10);
}

function clearTickInterval() {
  if (intervalId !== null) {
    window.clearInterval(intervalId);
    intervalId = null;
  }
}

function playGentleCompletionChime() {
  if (timerState.isMuted) {
    return;
  }
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      return;
    }
    if (!sharedAudioContext) {
      sharedAudioContext = new AudioContextClass();
    }
    if (sharedAudioContext.state === "suspended") {
      sharedAudioContext.resume().catch(() => {});
    }

    const startAt = sharedAudioContext.currentTime;
    const notesHz = [523.25, 659.25, 783.99];

    notesHz.forEach((frequency, index) => {
      const noteStart = startAt + index * 0.14;
      const oscillator = sharedAudioContext.createOscillator();
      const gainNode = sharedAudioContext.createGain();

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, noteStart);

      gainNode.gain.setValueAtTime(0.0001, noteStart);
      gainNode.gain.exponentialRampToValueAtTime(0.12, noteStart + 0.03);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.42);

      oscillator.connect(gainNode);
      gainNode.connect(sharedAudioContext.destination);

      oscillator.start(noteStart);
      oscillator.stop(noteStart + 0.44);
    });
  } catch {
    // Ignore Web Audio restrictions when browser blocks synthesized audio.
  }
}

function syncCountdownDomOnly() {
  if (!widgetContainer || !timerState.isOpen) {
    return;
  }
  const clockEl = widgetContainer.querySelector("#focus-timer-clock");
  const barFillEl = widgetContainer.querySelector("#focus-timer-bar-fill");
  if (clockEl) {
    clockEl.textContent = formatMinutesSeconds(timerState.remainingSeconds);
  }
  if (barFillEl) {
    barFillEl.style.width = `${calculateProgressPercent()}%`;
  }
}

function handleNaturalCountdownFinish() {
  clearTickInterval();
  timerState.isRunning = false;
  timerState.targetEndTimeMs = null;
  timerState.remainingSeconds = 0;
  timerState.isFinished = true;
  playGentleCompletionChime();
  renderWidget();
  timerCallbacks.onStateChange();
}

function startTickLoop() {
  clearTickInterval();
  intervalId = window.setInterval(() => {
    if (!timerState.isRunning || timerState.targetEndTimeMs === null) {
      return;
    }
    const msLeft = timerState.targetEndTimeMs - Date.now();
    if (msLeft <= 0) {
      handleNaturalCountdownFinish();
      return;
    }
    const nextSeconds = Math.ceil(msLeft / 1000);
    if (nextSeconds !== timerState.remainingSeconds) {
      timerState.remainingSeconds = nextSeconds;
      syncCountdownDomOnly();
    }
  }, 250);
}

function applyDurationMinutes(minutesValue) {
  const parsed = Number(minutesValue);
  if (!Number.isFinite(parsed)) {
    return;
  }
  const clampedMinutes = Math.max(
    MIN_CUSTOM_MINUTES,
    Math.min(MAX_CUSTOM_MINUTES, Math.round(parsed))
  );
  clearTickInterval();
  timerState.isRunning = false;
  timerState.targetEndTimeMs = null;
  timerState.durationMinutes = clampedMinutes;
  timerState.totalSeconds = clampedMinutes * 60;
  timerState.remainingSeconds = clampedMinutes * 60;
  timerState.isFinished = false;
  timerState.isMarkedComplete = false;
  renderWidget();
}

function toggleStartPause() {
  if (timerState.isMarkedComplete) {
    return;
  }
  if (timerState.isRunning) {
    if (timerState.targetEndTimeMs !== null) {
      timerState.remainingSeconds = Math.max(
        0,
        Math.ceil((timerState.targetEndTimeMs - Date.now()) / 1000)
      );
    }
    clearTickInterval();
    timerState.isRunning = false;
    timerState.targetEndTimeMs = null;
    renderWidget();
    return;
  }

  if (timerState.remainingSeconds <= 0) {
    timerState.remainingSeconds = timerState.totalSeconds;
    timerState.isFinished = false;
  }

  // Prime AudioContext during a direct user gesture so completion chime is permitted.
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass && !sharedAudioContext) {
      sharedAudioContext = new AudioContextClass();
    }
    if (sharedAudioContext?.state === "suspended") {
      sharedAudioContext.resume().catch(() => {});
    }
  } catch {
    // Ignore audio initialization failures.
  }

  timerState.isRunning = true;
  timerState.isFinished = false;
  timerState.targetEndTimeMs = Date.now() + timerState.remainingSeconds * 1000;
  startTickLoop();
  renderWidget();
}

function resetTimer() {
  clearTickInterval();
  timerState.isRunning = false;
  timerState.targetEndTimeMs = null;
  timerState.remainingSeconds = timerState.totalSeconds;
  timerState.isFinished = false;
  timerState.isMarkedComplete = false;
  renderWidget();
}

async function completeHabitFromTimer(shouldPlayChimeFirst) {
  if (timerState.isSubmittingComplete || timerState.habitId === null) {
    return;
  }
  const { canComplete } = timerCallbacks.canCompleteHabit(
    timerState.habitId,
    timerState.targetDateIso
  );
  if (!canComplete) {
    renderWidget();
    return;
  }

  clearTickInterval();
  timerState.isRunning = false;
  timerState.targetEndTimeMs = null;
  timerState.remainingSeconds = 0;
  timerState.isFinished = true;

  if (shouldPlayChimeFirst) {
    playGentleCompletionChime();
  }

  timerState.isSubmittingComplete = true;
  renderWidget();

  try {
    const didSucceed = await timerCallbacks.onMarkHabitComplete(
      timerState.habitId,
      timerState.targetDateIso
    );
    if (didSucceed) {
      timerState.isMarkedComplete = true;
    }
  } finally {
    timerState.isSubmittingComplete = false;
    renderWidget();
    timerCallbacks.onStateChange();
  }
}

function renderWidget() {
  if (!widgetContainer) {
    return;
  }
  if (!timerState.isOpen || timerState.habitId === null) {
    widgetContainer.hidden = true;
    widgetContainer.innerHTML = "";
    return;
  }

  widgetContainer.hidden = false;

  const todayIso = getTodayIsoDate();
  const dateLabel =
    timerState.targetDateIso === todayIso
      ? "Today"
      : formatShortDayMonth(timerState.targetDateIso);

  const { canComplete, lockReason } = timerCallbacks.canCompleteHabit(
    timerState.habitId,
    timerState.targetDateIso
  );

  const isCustomMinutes = !PRESET_MINUTES.includes(timerState.durationMinutes);
  const presetsHtml = PRESET_MINUTES.map((presetMin) => {
    const isActive = timerState.durationMinutes === presetMin;
    return `
      <button
        type="button"
        class="focus-preset-btn ${isActive ? "is-active" : ""}"
        data-timer-action="select-preset"
        data-minutes="${presetMin}"
        aria-pressed="${isActive}"
      >
        ${presetMin}m
      </button>
    `;
  }).join("");

  const muteIconSvg = timerState.isMuted
    ? `
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M2.5 6H5.2L8.8 3V13L5.2 10H2.5V6Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M11 6L14 10M14 6L11 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
    `
    : `
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M2.5 6H5.2L8.8 3V13L5.2 10H2.5V6Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M11.2 5.5C12.1 6.3 12.6 7.1 12.6 8C12.6 8.9 12.1 9.7 11.2 10.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
    `;

  let primaryStartLabel = "Start";
  if (timerState.isRunning) {
    primaryStartLabel = "Pause";
  } else if (
    timerState.remainingSeconds > 0 &&
    timerState.remainingSeconds < timerState.totalSeconds
  ) {
    primaryStartLabel = "Resume";
  } else if (timerState.isFinished && !timerState.isMarkedComplete) {
    primaryStartLabel = "Restart";
  }

  let checkOffSectionHtml = "";
  if (timerState.isMarkedComplete) {
    checkOffSectionHtml = `
      <div class="focus-complete-banner">
        <span>Habit marked complete for ${escapeHtml(dateLabel)}.</span>
      </div>
    `;
  } else if (timerState.isFinished) {
    checkOffSectionHtml = `
      <div class="focus-checkoff-stack">
        <button
          type="button"
          class="btn-primary focus-checkoff-btn"
          data-timer-action="mark-complete"
          ${!canComplete || timerState.isSubmittingComplete ? "disabled" : ""}
        >
          ${timerState.isSubmittingComplete ? "Saving..." : "Mark Habit Complete"}
        </button>
        ${
          !canComplete && lockReason
            ? `<p class="focus-lock-note">${escapeHtml(lockReason)}</p>`
            : ""
        }
      </div>
    `;
  } else {
    checkOffSectionHtml = `
      <div class="focus-checkoff-stack">
        <button
          type="button"
          class="btn-secondary focus-finish-early-btn"
          data-timer-action="finish-and-check"
          ${!canComplete || timerState.isSubmittingComplete ? "disabled" : ""}
        >
          Finish &amp; Check Off
        </button>
        ${
          !canComplete && lockReason
            ? `<p class="focus-lock-note">${escapeHtml(lockReason)}</p>`
            : ""
        }
      </div>
    `;
  }

  const statusTagHtml = timerState.isFinished
    ? `<span class="focus-status-pill is-done">Session Done</span>`
    : timerState.isRunning
    ? `<span class="focus-status-pill is-running">Focusing</span>`
    : `<span class="focus-status-pill">${escapeHtml(dateLabel)}</span>`;

  widgetContainer.innerHTML = `
    <div class="focus-timer-card">
      <div class="focus-timer-header">
        <div class="focus-timer-heading-group">
          <div class="focus-timer-eyebrow">
            <span>Focus Timer</span>
            ${statusTagHtml}
          </div>
          <div class="focus-timer-habit-name" title="${escapeHtml(timerState.habitName)}">
            ${escapeHtml(timerState.habitName)}
          </div>
        </div>
        <div class="focus-timer-top-actions">
          <button
            type="button"
            class="focus-icon-btn"
            data-timer-action="toggle-mute"
            aria-pressed="${timerState.isMuted}"
            aria-label="${timerState.isMuted ? "Unmute completion chime" : "Mute completion chime"}"
            title="${timerState.isMuted ? "Chime muted" : "Chime sound on"}"
          >
            ${muteIconSvg}
          </button>
          <button
            type="button"
            class="focus-icon-btn"
            data-timer-action="close-timer"
            aria-label="Close focus timer"
            title="Close focus timer"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M3 3L11 11M11 3L3 11" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
      </div>

      <div class="focus-clock-row">
        <div id="focus-timer-clock" class="focus-timer-clock">
          ${formatMinutesSeconds(timerState.remainingSeconds)}
        </div>
        <div class="focus-timer-controls-inline">
          ${
            timerState.isMarkedComplete
              ? ""
              : `<button type="button" class="btn-primary focus-ctrl-btn" data-timer-action="toggle-run">${primaryStartLabel}</button>`
          }
          <button type="button" class="btn-secondary focus-ctrl-btn" data-timer-action="reset-timer">
            Reset
          </button>
        </div>
      </div>

      <div class="focus-progress-track" aria-hidden="true">
        <div
          id="focus-timer-bar-fill"
          class="focus-progress-fill ${timerState.isFinished ? "is-complete" : ""}"
          style="width: ${calculateProgressPercent()}%"
        ></div>
      </div>

      <div class="focus-duration-row">
        <div class="focus-presets-group" role="group" aria-label="Focus duration presets">
          ${presetsHtml}
        </div>
        <form class="focus-custom-form" data-timer-form="custom-minutes">
          <input
            type="number"
            name="minutes"
            min="${MIN_CUSTOM_MINUTES}"
            max="${MAX_CUSTOM_MINUTES}"
            step="1"
            class="focus-custom-input ${isCustomMinutes ? "is-active" : ""}"
            value="${timerState.durationMinutes}"
            aria-label="Custom focus duration in minutes"
          >
          <button type="submit" class="focus-preset-btn">Set</button>
        </form>
      </div>

      ${checkOffSectionHtml}
    </div>
  `;
}

export const focusTimer = {
  mount(containerElement, callbacks = {}) {
    widgetContainer = containerElement;
    timerCallbacks = {
      ...timerCallbacks,
      ...callbacks,
    };

    if (!widgetContainer) {
      return;
    }

    widgetContainer.addEventListener("click", (event) => {
      const actionBtn = event.target.closest("[data-timer-action]");
      if (!actionBtn || actionBtn.disabled) {
        return;
      }
      const actionName = actionBtn.dataset.timerAction;
      if (actionName === "select-preset") {
        applyDurationMinutes(Number(actionBtn.dataset.minutes));
      } else if (actionName === "toggle-run") {
        toggleStartPause();
      } else if (actionName === "reset-timer") {
        resetTimer();
      } else if (actionName === "toggle-mute") {
        timerState.isMuted = !timerState.isMuted;
        renderWidget();
      } else if (actionName === "close-timer") {
        this.close();
      } else if (actionName === "mark-complete") {
        completeHabitFromTimer(false);
      } else if (actionName === "finish-and-check") {
        completeHabitFromTimer(true);
      }
    });

    widgetContainer.addEventListener("submit", (event) => {
      const customForm = event.target.closest('[data-timer-form="custom-minutes"]');
      if (!customForm) {
        return;
      }
      event.preventDefault();
      const formData = new FormData(customForm);
      const rawMinutes = Number(formData.get("minutes"));
      if (Number.isFinite(rawMinutes) && rawMinutes >= MIN_CUSTOM_MINUTES) {
        applyDurationMinutes(rawMinutes);
      }
    });
  },

  openForHabit({ habitId, habitName, targetDateIso }) {
    const numericId = Number(habitId);
    const resolvedDate = targetDateIso || getTodayIsoDate();
    const isSameSession =
      timerState.isOpen &&
      timerState.habitId === numericId &&
      timerState.targetDateIso === resolvedDate;

    timerState.isOpen = true;
    timerState.habitName = String(habitName || "Habit");

    if (!isSameSession) {
      clearTickInterval();
      timerState.habitId = numericId;
      timerState.targetDateIso = resolvedDate;
      timerState.isRunning = false;
      timerState.targetEndTimeMs = null;
      timerState.totalSeconds = timerState.durationMinutes * 60;
      timerState.remainingSeconds = timerState.totalSeconds;
      timerState.isFinished = false;
      timerState.isMarkedComplete = false;
      timerState.isSubmittingComplete = false;
    }

    renderWidget();
    timerCallbacks.onStateChange();
  },

  getActiveHabitSession() {
    if (!timerState.isOpen || timerState.habitId === null) {
      return null;
    }
    return {
      habitId: timerState.habitId,
      targetDateIso: timerState.targetDateIso,
    };
  },

  syncHabitCompletionState(habitId, targetDateIso, isCompleted) {
    if (
      !timerState.isOpen ||
      timerState.habitId !== Number(habitId) ||
      timerState.targetDateIso !== targetDateIso
    ) {
      return;
    }
    if (isCompleted) {
      clearTickInterval();
      timerState.isRunning = false;
      timerState.targetEndTimeMs = null;
      timerState.isFinished = true;
      timerState.isMarkedComplete = true;
    } else {
      timerState.isMarkedComplete = false;
    }
    renderWidget();
  },

  refreshViewContext() {
    if (timerState.isOpen) {
      renderWidget();
    }
  },

  close() {
    clearTickInterval();
    timerState.isOpen = false;
    timerState.isRunning = false;
    timerState.targetEndTimeMs = null;
    timerState.habitId = null;
    renderWidget();
    timerCallbacks.onStateChange();
  },
};
