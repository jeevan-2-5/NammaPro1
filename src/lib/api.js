/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
// Helper to make API calls to NammaPro backend server
const API_BASE = "";

let tokenUpgradePromise = null;

async function ensureValidBackendToken(forceRefresh = false) {
    const currentToken = localStorage.getItem("nammapro_token");
    const savedUserRaw = localStorage.getItem("nammapro_user");
    const needsUpgrade = forceRefresh || (currentToken && currentToken.startsWith("local_google_token_"));
    if (!needsUpgrade || !savedUserRaw) {
        return currentToken;
    }
    if (!tokenUpgradePromise) {
        tokenUpgradePromise = (async () => {
            try {
                const parsed = JSON.parse(savedUserRaw);
                if (!parsed?.email) return currentToken;
                const resp = await fetch(`${API_BASE}/api/auth/google`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        email: parsed.email,
                        name: parsed.name || parsed.email.split("@")[0],
                        avatar: parsed.avatar,
                        role: parsed.role
                    })
                });
                if (!resp.ok) return currentToken;
                const data = await resp.json();
                if (data?.token && data?.user) {
                    localStorage.setItem("nammapro_token", data.token);
                    localStorage.setItem("nammapro_user", JSON.stringify(data.user));
                    return data.token;
                }
                return currentToken;
            }
            catch {
                return currentToken;
            }
            finally {
                tokenUpgradePromise = null;
            }
        })();
    }
    return tokenUpgradePromise;
}

export async function fetchApi(endpoint, options = {}) {
    let token = localStorage.getItem("nammapro_token");
    if (!endpoint.startsWith("/api/auth/") && token && token.startsWith("local_google_token_")) {
        token = await ensureValidBackendToken();
    }

    const doFetch = (authToken) => {
        const headers = {
            "Content-Type": "application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            ...(options.headers || {})
        };
        return fetch(`${API_BASE}${endpoint}`, {
            ...options,
            headers
        });
    };

    let response = await doFetch(token);

    // If a cached Google session got 401/403, automatically re-sync token once and retry
    if ((response.status === 401 || response.status === 403) && !endpoint.startsWith("/api/auth/")) {
        const refreshedToken = await ensureValidBackendToken(true);
        if (refreshedToken && refreshedToken !== token) {
            response = await doFetch(refreshedToken);
        }
    }

    if (!response.ok) {
        let errMessage = "";
        try {
            const rawText = await response.text();
            try {
                const errData = JSON.parse(rawText);
                errMessage = errData.error || errData.message || "";
            }
            catch {
                errMessage = response.status === 404
                    ? `API route not found (${endpoint}). Verify backend deployment.`
                    : `Server error (${response.status}): ${response.statusText || "Request failed"}`;
            }
        }
        catch {
            errMessage = `Request failed (${response.status})`;
        }
        throw new Error(errMessage || "Something went wrong");
    }
    return response.json();
}
