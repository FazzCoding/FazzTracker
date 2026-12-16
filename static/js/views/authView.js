export function renderAuthView(containerElement, authContext, handlers) {
  const { activeTab, isSubmitting, demoSeedHabitsCount = 0 } = authContext;
  const isRegisterMode = activeTab === "register";

  const carryOverCheckboxHtml =
    isRegisterMode && demoSeedHabitsCount > 0
      ? `
        <label class="auth-carryover-label">
          <input
            type="checkbox"
            name="carry_over_demo"
            class="habit-checkbox"
            value="1"
            checked
            ${isSubmitting ? "disabled" : ""}
          >
          <span class="auth-carryover-text">
            Carry over my Demo habit list (${demoSeedHabitsCount} habit${demoSeedHabitsCount === 1 ? "" : "s"} &mdash; starts fresh at 0 progress)
          </span>
        </label>
      `
      : "";

  const nameFieldHtml = isRegisterMode
    ? `
      <div>
        <label class="field-label" for="auth-name-input">Name</label>
        <input
          id="auth-name-input"
          name="name"
          type="text"
          class="text-input"
          required
          maxlength="120"
          autocomplete="name"
          placeholder="Your display name"
          ${isSubmitting ? "disabled" : ""}
        >
      </div>
    `
    : "";

  containerElement.innerHTML = `
    <section class="auth-screen" aria-label="Authentication">
      <div class="auth-card">
        <div class="auth-brand">
          <span class="auth-app-label">FazzTracker</span>
          <h1 class="auth-heading">${isRegisterMode ? "Create Account" : "Sign In"}</h1>
          <p class="auth-subtitle">
            Track daily habits across yearly, monthly, and weekly calendar views.
          </p>
        </div>

        <div class="segmented-control auth-tabs" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected="${!isRegisterMode}"
            class="segmented-btn ${!isRegisterMode ? "is-active" : ""}"
            data-auth-action="switch-tab"
            data-tab="login"
            ${isSubmitting ? "disabled" : ""}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="${isRegisterMode}"
            class="segmented-btn ${isRegisterMode ? "is-active" : ""}"
            data-auth-action="switch-tab"
            data-tab="register"
            ${isSubmitting ? "disabled" : ""}
          >
            Register
          </button>
        </div>

        <form class="auth-form" id="auth-credentials-form">
          ${nameFieldHtml}
          <div>
            <label class="field-label" for="auth-email-input">Email</label>
            <input
              id="auth-email-input"
              name="email"
              type="email"
              class="text-input"
              required
              maxlength="255"
              autocomplete="email"
              placeholder="you@example.com"
              ${isSubmitting ? "disabled" : ""}
            >
          </div>
          <div>
            <label class="field-label" for="auth-password-input">Password</label>
            <input
              id="auth-password-input"
              name="password"
              type="password"
              class="text-input"
              required
              minlength="8"
              maxlength="72"
              autocomplete="${isRegisterMode ? "new-password" : "current-password"}"
              placeholder="${isRegisterMode ? "8 to 72 characters" : "Enter your password"}"
              ${isSubmitting ? "disabled" : ""}
            >
          </div>
          ${carryOverCheckboxHtml}
          <button
            type="submit"
            class="btn-primary auth-submit-btn"
            ${isSubmitting ? "disabled" : ""}
          >
            ${isSubmitting ? "Please wait..." : isRegisterMode ? "Create Account" : "Sign In"}
          </button>
        </form>

        <div class="auth-divider">or explore instantly</div>

        <div class="auth-alt-actions">
          <button
            type="button"
            class="btn-guest"
            data-auth-action="guest-login"
            ${isSubmitting ? "disabled" : ""}
          >
            <span>Try Demo (Guest Mode)</span>
          </button>
          <p class="auth-hint">Instant demo account pre-loaded with sample habits and streaks.</p>
        </div>
      </div>
    </section>
  `;

  containerElement.onclick = (event) => {
    const actionButton = event.target.closest("[data-auth-action]");
    if (!actionButton || actionButton.disabled) {
      return;
    }
    const actionName = actionButton.dataset.authAction;
    if (actionName === "switch-tab") {
      handlers.onSwitchTab(actionButton.dataset.tab);
    } else if (actionName === "guest-login") {
      handlers.onGuestLogin();
    }
  };

  containerElement.onchange = null;

  containerElement.onsubmit = (event) => {
    const credentialsForm = event.target.closest("#auth-credentials-form");
    if (!credentialsForm) {
      return;
    }
    event.preventDefault();
    const formData = new FormData(credentialsForm);
    const emailValue = String(formData.get("email") || "").trim();
    const passwordValue = String(formData.get("password") || "");
    const nameValue = String(formData.get("name") || "").trim();

    if (isRegisterMode) {
      handlers.onRegister({
        name: nameValue,
        email: emailValue,
        password: passwordValue,
        carryOverDemoHabits: Boolean(formData.get("carry_over_demo")),
      });
    } else {
      handlers.onLogin({
        email: emailValue,
        password: passwordValue,
      });
    }
  };
}
