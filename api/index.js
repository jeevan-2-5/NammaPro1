import app from "../server.js";

export default function handler(req, res) {
  try {
    const urlObj = new URL(req.url || "/", "http://localhost");
    const vpath = urlObj.searchParams.get("__vpath");
    if (vpath !== null) {
      urlObj.searchParams.delete("__vpath");
      const qs = urlObj.searchParams.toString();
      const cleanPath = vpath.replace(/^\/+/, "");
      if (urlObj.pathname === "/api/index" || urlObj.pathname === "/api" || urlObj.pathname === "/api/") {
        req.url = `/api${cleanPath ? `/${cleanPath}` : ""}${qs ? `?${qs}` : ""}`;
      } else {
        req.url = `${urlObj.pathname}${qs ? `?${qs}` : ""}`;
      }
    }
  } catch {
    // Keep original req.url if URL parsing fails
  }
  return app(req, res);
}
