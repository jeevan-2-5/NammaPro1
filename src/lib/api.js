/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
// Helper to make API calls to NammaPro backend server
const API_BASE = "";

export async function fetchApi(endpoint, options = {}) {
    const token = localStorage.getItem("nammapro_token");
    const headers = {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {})
    };
    const response = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers
    });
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
