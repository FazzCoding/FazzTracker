import { demoSandbox } from "./demoSandbox.js";

const TOKEN_STORAGE_KEY = "fazztracker_access_token";

let unauthorizedCallback = null;

export function getAuthToken() {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(tokenValue) {
  try {
    if (tokenValue) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, tokenValue);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}

export function clearAuthToken() {
  demoSandbox.clear();
  setAuthToken(null);
}

export function setUnauthorizedHandler(handlerFn) {
  unauthorizedCallback = handlerFn;
}

async function requestJson(url, options = {}) {
  const { skipAuthRedirect = false, headers: customHeaders = {}, ...restOptions } = options;
  const activeToken = getAuthToken();

  const mergedHeaders = {
    "Content-Type": "application/json",
    ...customHeaders,
  };
  if (activeToken) {
    mergedHeaders.Authorization = `Bearer ${activeToken}`;
  }

  const response = await fetch(url, {
    ...restOptions,
    headers: mergedHeaders,
  });

  if (!response.ok) {
    let errorMessage = `Request failed (${response.status})`;
    try {
      const errorPayload = await response.json();
      if (typeof errorPayload.detail === "string") {
        errorMessage = errorPayload.detail;
      } else if (Array.isArray(errorPayload.detail) && errorPayload.detail.length > 0) {
        errorMessage = errorPayload.detail[0].msg || errorMessage;
      }
    } catch {
      // Keep fallback status message when response body is not JSON.
    }

    if (response.status === 401 && !skipAuthRedirect) {
      clearAuthToken();
      if (typeof unauthorizedCallback === "function") {
        unauthorizedCallback(errorMessage);
      }
    }

    throw new Error(errorMessage);
  }

  return response.json();
}

export const api = {
  register(payload) {
    return requestJson("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    });
  },

  login(payload) {
    return requestJson("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    });
  },

  loginGuest() {
    return requestJson("/api/auth/guest", {
      method: "POST",
      skipAuthRedirect: true,
    });
  },

  async getMe() {
    if (demoSandbox.isActive()) {
      return demoSandbox.getMe();
    }
    return requestJson("/api/auth/me");
  },

  async initDemoSandbox() {
    const snapshot = await requestJson("/api/auth/demo-snapshot");
    return demoSandbox.initializeFromSnapshot(snapshot);
  },

  async resetDemoSandbox() {
    if (demoSandbox.isActive()) {
      return demoSandbox.resetToInitialSnapshot();
    }
    const snapshot = await requestJson("/api/auth/demo-snapshot");
    return demoSandbox.initializeFromSnapshot(snapshot);
  },

  clearDemoSandbox() {
    demoSandbox.clear();
  },

  async updatePreferences(payload) {
    if (demoSandbox.isActive()) {
      return demoSandbox.updatePreferences(payload);
    }
    return requestJson("/api/auth/preferences", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  async updateProfile(payload) {
    if (demoSandbox.isActive()) {
      return demoSandbox.updatePreferences(payload);
    }
    return requestJson("/api/auth/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  changePassword(payload) {
    return requestJson("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteAccount(payload) {
    return requestJson("/api/auth/me", {
      method: "DELETE",
      body: JSON.stringify(payload),
    });
  },

  getAdminUsers() {
    return requestJson("/api/admin/users");
  },

  deleteAdminUser(userId) {
    return requestJson(`/api/admin/users/${userId}`, {
      method: "DELETE",
    });
  },

  resetGuestDemo() {
    return requestJson("/api/admin/reset-guest", {
      method: "POST",
    });
  },

  async getHabits(shouldIncludeArchived = false) {
    if (demoSandbox.isActive()) {
      return demoSandbox.getHabits(shouldIncludeArchived);
    }
    const querySuffix = shouldIncludeArchived ? "?include_archived=true" : "";
    return requestJson(`/api/habits${querySuffix}`);
  },

  async createHabit(payload) {
    if (demoSandbox.isActive()) {
      return demoSandbox.createHabit(payload);
    }
    return requestJson("/api/habits", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateHabit(habitId, payload) {
    if (demoSandbox.isActive()) {
      return demoSandbox.updateHabit(habitId, payload);
    }
    return requestJson(`/api/habits/${habitId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  async reorderHabits(items) {
    if (demoSandbox.isActive()) {
      return demoSandbox.reorderHabits(items);
    }
    return requestJson("/api/habits/reorder", {
      method: "PATCH",
      body: JSON.stringify(items),
    });
  },

  async archiveHabit(habitId) {
    if (demoSandbox.isActive()) {
      return demoSandbox.archiveHabit(habitId);
    }
    return requestJson(`/api/habits/${habitId}/archive`, {
      method: "POST",
    });
  },

  async unarchiveHabit(habitId) {
    if (demoSandbox.isActive()) {
      return demoSandbox.unarchiveHabit(habitId);
    }
    return requestJson(`/api/habits/${habitId}/unarchive`, {
      method: "POST",
    });
  },

  async deleteHabit(habitId) {
    if (demoSandbox.isActive()) {
      return demoSandbox.deleteHabit(habitId);
    }
    return requestJson(`/api/habits/${habitId}`, {
      method: "DELETE",
    });
  },

  async applyPreset(presetKey) {
    if (demoSandbox.isActive()) {
      return demoSandbox.applyPreset(presetKey);
    }
    return requestJson("/api/habits/presets", {
      method: "POST",
      body: JSON.stringify({ preset: presetKey }),
    });
  },

  async getYearCalendar(year) {
    if (demoSandbox.isActive()) {
      return demoSandbox.getYearCalendar(year);
    }
    return requestJson(`/api/calendar/year/${year}`);
  },

  async getMonthCalendar(year, month) {
    if (demoSandbox.isActive()) {
      return demoSandbox.getMonthCalendar(year, month);
    }
    return requestJson(`/api/calendar/month/${year}/${month}`);
  },

  async getWeekCalendar(dateString) {
    if (demoSandbox.isActive()) {
      return demoSandbox.getWeekCalendar(dateString);
    }
    return requestJson(`/api/calendar/week/${dateString}`);
  },

  async getDayCalendar(dateString) {
    if (demoSandbox.isActive()) {
      return demoSandbox.getDayCalendar(dateString);
    }
    return requestJson(`/api/calendar/day/${dateString}`);
  },

  async getInsights(year = null, month = null) {
    if (demoSandbox.isActive()) {
      return demoSandbox.getInsights(year, month);
    }
    const queryParams = new URLSearchParams();
    if (year !== null && year !== undefined) {
      queryParams.set("year", String(year));
    }
    if (month !== null && month !== undefined) {
      queryParams.set("month", String(month));
    }
    const queryString = queryParams.toString();
    return requestJson(queryString ? `/api/insights?${queryString}` : "/api/insights");
  },

  async upsertLog(payload) {
    if (demoSandbox.isActive()) {
      return demoSandbox.upsertLog(payload);
    }
    return requestJson("/api/logs", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async getCheckin(dateString) {
    if (demoSandbox.isActive()) {
      return demoSandbox.getCheckin(dateString);
    }
    return requestJson(`/api/checkins/${dateString}`);
  },

  async upsertCheckin(dateString, payload) {
    if (demoSandbox.isActive()) {
      return demoSandbox.upsertCheckin(dateString, payload);
    }
    return requestJson(`/api/checkins/${dateString}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async downloadCsvExport({ startDate = null, endDate = null } = {}) {
    if (demoSandbox.isActive()) {
      return demoSandbox.downloadCsvExport({ startDate, endDate });
    }
    const queryParams = new URLSearchParams();
    if (startDate) {
      queryParams.set("start_date", startDate);
    }
    if (endDate) {
      queryParams.set("end_date", endDate);
    }
    const queryString = queryParams.toString();
    const requestUrl = queryString ? `/api/export/csv?${queryString}` : "/api/export/csv";

    const activeToken = getAuthToken();
    const headers = {};
    if (activeToken) {
      headers.Authorization = `Bearer ${activeToken}`;
    }

    const response = await fetch(requestUrl, {
      method: "GET",
      headers,
    });

    if (!response.ok) {
      let errorMessage = `Export failed (${response.status})`;
      try {
        const errorPayload = await response.json();
        if (typeof errorPayload.detail === "string") {
          errorMessage = errorPayload.detail;
        }
      } catch {
        // Keep fallback status error message.
      }

      if (response.status === 401) {
        clearAuthToken();
        if (typeof unauthorizedCallback === "function") {
          unauthorizedCallback(errorMessage);
        }
      }
      throw new Error(errorMessage);
    }

    const disposition = response.headers.get("Content-Disposition") || "";
    const filenameMatch = disposition.match(/filename="([^"]+)"/i);
    const filename = filenameMatch ? filenameMatch[1] : "fazztracker-export.csv";
    const blob = await response.blob();
    return { blob, filename };
  },

  async downloadJsonBackup() {
    const activeToken = getAuthToken();
    const headers = {};
    if (activeToken) {
      headers.Authorization = `Bearer ${activeToken}`;
    }

    const response = await fetch("/api/export/json", {
      method: "GET",
      headers,
    });

    if (!response.ok) {
      let errorMessage = `JSON export failed (${response.status})`;
      try {
        const errorPayload = await response.json();
        if (typeof errorPayload.detail === "string") {
          errorMessage = errorPayload.detail;
        }
      } catch {
        // Keep fallback error message.
      }
      if (response.status === 401) {
        clearAuthToken();
        if (typeof unauthorizedCallback === "function") {
          unauthorizedCallback(errorMessage);
        }
      }
      throw new Error(errorMessage);
    }

    const disposition = response.headers.get("Content-Disposition") || "";
    const filenameMatch = disposition.match(/filename="([^"]+)"/i);
    const filename = filenameMatch ? filenameMatch[1] : "fazztracker-backup.json";
    const blob = await response.blob();
    return { blob, filename };
  },

  importJsonBackup(backupPayload) {
    return requestJson("/api/import/json", {
      method: "POST",
      body: JSON.stringify(backupPayload),
    });
  },
};
