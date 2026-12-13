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

  getMe() {
    return requestJson("/api/auth/me");
  },

  updatePreferences(payload) {
    return requestJson("/api/auth/preferences", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  getHabits(shouldIncludeArchived = false) {
    const querySuffix = shouldIncludeArchived ? "?include_archived=true" : "";
    return requestJson(`/api/habits${querySuffix}`);
  },

  createHabit(payload) {
    return requestJson("/api/habits", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateHabit(habitId, payload) {
    return requestJson(`/api/habits/${habitId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  archiveHabit(habitId) {
    return requestJson(`/api/habits/${habitId}/archive`, {
      method: "POST",
    });
  },

  unarchiveHabit(habitId) {
    return requestJson(`/api/habits/${habitId}/unarchive`, {
      method: "POST",
    });
  },

  deleteHabit(habitId) {
    return requestJson(`/api/habits/${habitId}`, {
      method: "DELETE",
    });
  },

  applyPreset(presetKey) {
    return requestJson("/api/habits/presets", {
      method: "POST",
      body: JSON.stringify({ preset: presetKey }),
    });
  },

  getYearCalendar(year) {
    return requestJson(`/api/calendar/year/${year}`);
  },

  getMonthCalendar(year, month) {
    return requestJson(`/api/calendar/month/${year}/${month}`);
  },

  getWeekCalendar(dateString) {
    return requestJson(`/api/calendar/week/${dateString}`);
  },

  getDayCalendar(dateString) {
    return requestJson(`/api/calendar/day/${dateString}`);
  },

  upsertLog(payload) {
    return requestJson("/api/logs", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async downloadCsvExport({ startDate = null, endDate = null } = {}) {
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
};
