import React, { useState, useEffect, useMemo } from "react";
import { fetchApi } from "../lib/api";
import {
  BarChart3, Users, ShieldAlert, CheckCircle, ShieldCheck, Activity,
  UserCheck, Database, Copy, RefreshCw, Mail, Trash2, Search, X
} from "lucide-react";
import { ProfessionalProfile } from "../types";

interface AdminPanelProps {
  user: any;
}

export default function AdminPanel({ user }: AdminPanelProps) {
  const [stats, setStats] = useState<any>(null);
  const [dbStatus, setDbStatus] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeLogTab, setActiveLogTab] = useState<"audit" | "emails">("audit");
  const [expertTab, setExpertTab] = useState<"pending" | "approved">("pending");
  const [expertSearch, setExpertSearch] = useState("");
  const [selectedPro, setSelectedPro] = useState<ProfessionalProfile | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);

  useEffect(() => {
    loadStats();
    loadDbStatus();
  }, []);

  const showNotice = (type: "success" | "error", text: string) => {
    setStatusNotice({ type, text });
    setTimeout(() => {
      setStatusNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const loadStats = async () => {
    try {
      setIsLoading(true);
      const data = await fetchApi("/api/admin/stats");
      setStats(data);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const loadDbStatus = async () => {
    try {
      const data = await fetchApi("/api/supabase/status");
      setDbStatus(data);
    } catch (err) {
      console.error("Failed loading Supabase status:", err);
    }
  };

  const handleSync = async () => {
    try {
      setIsSyncing(true);
      const res = await fetchApi("/api/supabase/sync", { method: "POST" });
      showNotice("success", res.message || "Synchronization completed successfully!");
      loadDbStatus();
    } catch (err: any) {
      showNotice("error", err.message || "Sync failed. Check Supabase connection and tables.");
    } finally {
      setIsSyncing(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleApprovePro = async (proId: string, proName: string) => {
    try {
      await fetchApi("/api/admin/verify-pro", {
        method: "POST",
        body: JSON.stringify({ proId, isVerified: true })
      });
      showNotice("success", `${proName} approved and verified.`);
      setSelectedPro(null);
      loadStats();
    } catch {
      showNotice("error", "Error approving expert.");
    }
  };

  const handleRemovePro = async (proId: string, proName: string) => {
    try {
      await fetchApi(`/api/admin/professionals/${proId}`, {
        method: "DELETE"
      });
      showNotice("success", `${proName} has been removed from the platform.`);
      setSelectedPro(null);
      loadStats();
    } catch {
      showNotice("error", "Error removing expert profile.");
    }
  };

  const handleUpdateBookingStatus = async (bookingId: string, status: string) => {
    try {
      await fetchApi(`/api/bookings/${bookingId}/status`, {
        method: "PUT",
        body: JSON.stringify({ status })
      });
      showNotice("success", `Booking #${bookingId} updated to ${status.replace("_", " ")}.`);
      loadStats();
    } catch {
      showNotice("error", "Error updating booking status.");
    }
  };

  const handleSendTestEmail = async () => {
    try {
      setIsSendingTestEmail(true);
      const res = await fetchApi("/api/admin/test-email", {
        method: "POST",
        body: JSON.stringify({ recipient: user?.email || "jeevanpvt25226@gmail.com" })
      });
      if (res?.deliveryStatus === "sent") {
        showNotice("success", `Real test email delivered to ${res.recipient}!`);
      } else if (res?.deliveryStatus === "failed") {
        showNotice("error", `Email failed: ${res.deliveryError || "Check SMTP/Resend Secrets."}`);
      } else {
        showNotice("error", res?.deliveryError || "Email logged only — configure SMTP_USER & SMTP_PASS or RESEND_API_KEY in Secrets.");
      }
      loadStats();
    } catch (err: any) {
      showNotice("error", err?.message || "Failed to send test email.");
    } finally {
      setIsSendingTestEmail(false);
    }
  };

  const pendingExperts: ProfessionalProfile[] = useMemo(
    () => (stats?.professionals || []).filter((p: ProfessionalProfile) => !p.isVerified),
    [stats?.professionals]
  );

  const approvedExperts: ProfessionalProfile[] = useMemo(() => {
    const q = expertSearch.trim().toLowerCase();
    return (stats?.professionals || [])
      .filter((p: ProfessionalProfile) => p.isVerified)
      .filter(
        (p: ProfessionalProfile) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          p.city.toLowerCase().includes(q)
      );
  }, [stats?.professionals, expertSearch]);

  const sortedBookings = useMemo(() => {
    return [...(stats?.bookings || [])].sort(
      (a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  }, [stats?.bookings]);

  const formatTimestamp = (ts: string) => {
    if (!ts) return "";
    const d = new Date(ts);
    if (isNaN(d.getTime())) return ts;
    return d.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  };

  if (isLoading) {
    return (
      <div className="p-12 text-center text-slate-400 glass-card rounded-2xl border border-slate-200/40 dark:border-white/10 max-w-md mx-auto my-8">
        <Activity className="w-8 h-8 animate-spin mx-auto mb-3 text-blue-500" />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Retrieving Master Admin metrics ledger...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {statusNotice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
            statusNotice.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300"
          }`}
        >
          <span>{statusNotice.text}</span>
          <button
            onClick={() => setStatusNotice(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Platform Level KPI cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="glass-card rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">Total Platform GMV</p>
              <h3 className="text-3xl font-mono font-extrabold text-blue-600 dark:text-blue-400">${(stats?.totalRevenue || 0).toFixed(2)}</h3>
            </div>
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/30 rounded-xl">
              <BarChart3 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-4">Includes 18% GST and platform fees</div>
        </div>

        <div className="glass-card rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">Active Customers</p>
              <h3 className="text-3xl font-mono font-extrabold text-slate-800 dark:text-white">{stats?.activeCustomersCount || 0}</h3>
            </div>
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/30 rounded-xl">
              <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-4">Verified active sessions</div>
        </div>

        <div className="glass-card rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">Active Experts</p>
              <h3 className="text-3xl font-mono font-extrabold text-slate-800 dark:text-white">{stats?.activeProfessionalsCount || 0}</h3>
            </div>
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/30 rounded-xl">
              <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-4">
            Pending Verifications: <span className="font-bold text-amber-500">{stats?.pendingVerifications || 0}</span>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">Completed Bookings</p>
              <h3 className="text-3xl font-mono font-extrabold text-slate-800 dark:text-white">{stats?.completedBookingsCount || 0}</h3>
            </div>
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/30 rounded-xl">
              <CheckCircle className="w-5 h-5 text-emerald-500" />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-4">
            Total Bookings: <span className="font-bold text-slate-300">{sortedBookings.length}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Clean Expert Verification & Directory Management */}
        <div className="lg:col-span-2 glass-card rounded-2xl p-6 shadow-sm flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4 border-slate-200/40 dark:border-white/10 mb-5">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div>
                <h3 className="font-bold text-slate-800 dark:text-white text-base">Expert Verification & Profiles</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Approve new experts or click any profile to inspect and remove
                </p>
              </div>
            </div>

            <div className="flex gap-1.5 p-1 bg-slate-100 dark:bg-slate-900/60 rounded-xl border border-slate-200/20 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => { setExpertTab("pending"); setSelectedPro(null); }}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  expertTab === "pending"
                    ? "bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm"
                    : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                }`}
              >
                Pending ({pendingExperts.length})
              </button>
              <button
                type="button"
                onClick={() => { setExpertTab("approved"); setSelectedPro(null); }}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  expertTab === "approved"
                    ? "bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm"
                    : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                }`}
              >
                Approved ({(stats?.professionals || []).length - pendingExperts.length})
              </button>
            </div>
          </div>

          {expertTab === "approved" && (
            <div className="relative mb-4">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={expertSearch}
                onChange={(e) => setExpertSearch(e.target.value)}
                placeholder="Search approved experts by name, skill, or city..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-900/60 border border-slate-200/40 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-blue-500 text-slate-800 dark:text-slate-100"
              />
            </div>
          )}

          {selectedPro && (
            <div className="mb-4 p-4 rounded-xl border border-blue-500/30 bg-blue-500/5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src={selectedPro.avatar}
                    alt={selectedPro.name}
                    className="w-12 h-12 rounded-full object-cover border border-blue-500/40"
                  />
                  <div>
                    <h4 className="font-bold text-sm text-slate-800 dark:text-white">{selectedPro.name}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{selectedPro.title}</p>
                    <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      <span>City: <strong>{selectedPro.city}</strong></span>
                      <span>Rate: <strong className="font-mono text-emerald-500">${selectedPro.hourlyRate}/hr</strong></span>
                      <span>Rating: <strong>{selectedPro.rating} ★</strong></span>
                      <span>Experience: <strong>{selectedPro.experienceYears} yrs</strong></span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPro(null)}
                  className="text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {selectedPro.bio && (
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{selectedPro.bio}</p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/20 dark:border-white/10">
                {!selectedPro.isVerified && (
                  <button
                    type="button"
                    onClick={() => handleApprovePro(selectedPro.id, selectedPro.name)}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-all cursor-pointer"
                  >
                    Approve Expert
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleRemovePro(selectedPro.id, selectedPro.name)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg transition-all cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Expert
                </button>
              </div>
            </div>
          )}

          <div className="space-y-3 overflow-y-auto max-h-[360px] pr-1">
            {expertTab === "pending" ? (
              pendingExperts.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  All expert applications have been reviewed. Switch to <strong>Approved</strong> to manage existing profiles.
                </div>
              ) : (
                pendingExperts.map((pro) => (
                  <div
                    key={pro.id}
                    onClick={() => setSelectedPro(pro)}
                    className="border border-slate-200/40 dark:border-white/10 rounded-xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/45 dark:bg-slate-950/20 hover:border-blue-500/40 transition-all cursor-pointer"
                  >
                    <div className="flex items-start gap-3">
                      <img src={pro.avatar} alt={pro.name} className="w-11 h-11 rounded-full object-cover border border-slate-200/40 dark:border-white/10" />
                      <div>
                        <h4 className="font-bold text-slate-800 dark:text-white text-sm">{pro.name}</h4>
                        <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{pro.title}</p>
                        <div className="flex gap-3 text-[10px] text-slate-500 dark:text-slate-400 mt-1.5 font-medium">
                          <span>Rate: <strong className="font-mono text-emerald-600 dark:text-emerald-400">${pro.hourlyRate}/hr</strong></span>
                          <span>City: <strong>{pro.city}</strong></span>
                          <span>Exp: <strong>{pro.experienceYears} Years</strong></span>
                        </div>
                      </div>
                    </div>

                    <div className="flex gap-2 w-full sm:w-auto justify-end" onClick={(e) => e.stopPropagation()}>
                      <button
                        id={`verify-btn-${pro.id}`}
                        type="button"
                        onClick={() => handleApprovePro(pro.id, pro.name)}
                        className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                      >
                        Approve Expert
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemovePro(pro.id, pro.name)}
                        className="px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-bold rounded-lg border border-rose-500/20 transition-all cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )
            ) : approvedExperts.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                No approved experts match your search.
              </div>
            ) : (
              approvedExperts.map((pro) => (
                <button
                  key={pro.id}
                  type="button"
                  onClick={() => setSelectedPro(pro)}
                  className={`w-full text-left border rounded-xl p-3.5 flex items-center justify-between gap-4 transition-all cursor-pointer ${
                    selectedPro?.id === pro.id
                      ? "border-blue-500/50 bg-blue-500/10"
                      : "border-slate-200/40 dark:border-white/10 bg-white/45 dark:bg-slate-950/20 hover:border-blue-500/30"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img src={pro.avatar} alt={pro.name} className="w-10 h-10 rounded-full object-cover border border-slate-200/40 dark:border-white/10 shrink-0" />
                    <div className="min-w-0">
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm truncate">{pro.name}</h4>
                      <p className="text-xs text-slate-400 dark:text-slate-500 truncate">{pro.title} • {pro.city}</p>
                    </div>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 text-[11px] font-bold">
                    <CheckCircle className="w-3 h-3" />
                    Approved
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Audit Logs & Email Logs panel */}
        <div className="glass-card rounded-2xl p-6 shadow-sm flex flex-col">
          <div className="flex flex-col mb-4">
            <div className="flex items-center justify-between border-b pb-3 border-slate-200/40 dark:border-white/10">
              <div className="flex items-center gap-2">
                {activeLogTab === "audit" ? (
                  <Activity className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                ) : (
                  <Mail className="w-5 h-5 text-indigo-500" />
                )}
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-white text-base">
                    {activeLogTab === "audit" ? "Real-time Audit Logs" : "Email Dispatch Logs"}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeLogTab === "audit" ? "Security & platform activity trail" : "Automated booking & contact notifications"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadStats}
                className="p-1.5 rounded-lg hover:bg-slate-200/50 dark:hover:bg-white/10 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                title="Refresh logs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex gap-2 mt-3 p-1 bg-slate-100 dark:bg-slate-900/60 rounded-xl border border-slate-200/20">
              <button
                id="tab-audit-logs"
                type="button"
                onClick={() => setActiveLogTab("audit")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  activeLogTab === "audit"
                    ? "bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm"
                    : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                Audit Logs ({(stats?.auditLogs || []).length})
              </button>
              <button
                id="tab-email-logs"
                type="button"
                onClick={() => setActiveLogTab("emails")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  activeLogTab === "emails"
                    ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm"
                    : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Email Logs ({(stats?.emailLogs || []).length})
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto max-h-[360px] space-y-4 pr-1">
            {activeLogTab === "audit" ? (
              <>
                {(stats?.auditLogs || []).map((log: any) => (
                  <div key={log.id} className="border-l-2 border-blue-500 dark:border-blue-400 pl-3 py-1 space-y-1">
                    <div className="flex justify-between items-center gap-2 text-[10px] text-slate-400">
                      <span className="font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 rounded">{log.action}</span>
                      <span className="font-mono shrink-0">{formatTimestamp(log.timestamp)}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium break-words">{log.details}</p>
                  </div>
                ))}
                {(stats?.auditLogs || []).length === 0 && (
                  <p className="text-slate-400 text-xs text-center py-12">No audit logs recorded yet.</p>
                )}
              </>
            ) : (
              <>
                <div
                  className={`p-2.5 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                    stats?.emailConfig?.configured
                      ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300"
                  }`}
                >
                  <div className="min-w-0">
                    <span className="font-bold block">
                      {stats?.emailConfig?.configured
                        ? `Live Mail Active (${stats.emailConfig.provider})`
                        : "Log-Only Mode — Real Email Not Configured"}
                    </span>
                    <span className="text-[10px] opacity-85 block truncate">
                      {stats?.emailConfig?.configured
                        ? `Sending from: ${stats.emailConfig.sender}`
                        : "Set SMTP_USER + SMTP_PASS (Gmail App Password) or RESEND_API_KEY in Secrets."}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleSendTestEmail}
                    disabled={isSendingTestEmail}
                    className="shrink-0 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[10px] font-bold cursor-pointer"
                  >
                    {isSendingTestEmail ? "Sending..." : "Test Email"}
                  </button>
                </div>

                {(stats?.emailLogs || []).map((email: any) => (
                  <div key={email.id} className="border-l-2 border-indigo-500 pl-3 py-1.5 space-y-1.5 bg-indigo-50/10 dark:bg-indigo-950/5 rounded-r-lg p-2">
                    <div className="flex justify-between items-center gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="uppercase font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400 text-[9px] shrink-0">
                          {email.type || "email"}
                        </span>
                        {email.deliveryStatus === "sent" && (
                          <span className="uppercase font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[9px] shrink-0">
                            Sent
                          </span>
                        )}
                        {email.deliveryStatus === "failed" && (
                          <span className="uppercase font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[9px] shrink-0">
                            Failed
                          </span>
                        )}
                        {email.deliveryStatus === "logged_only" && (
                          <span className="uppercase font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[9px] shrink-0">
                            Log Only
                          </span>
                        )}
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400 font-mono truncate" title={email.recipient}>
                          {email.recipient}
                        </span>
                      </div>
                      <span className="font-mono text-slate-400 shrink-0">{formatTimestamp(email.timestamp)}</span>
                    </div>
                    <h4 className="text-xs font-bold text-slate-800 dark:text-white leading-tight">{email.subject}</h4>
                    {email.deliveryError && email.deliveryStatus !== "sent" && (
                      <p className="text-[10px] text-amber-600 dark:text-amber-400">{email.deliveryError}</p>
                    )}
                    <pre className="text-[10px] text-slate-500 dark:text-slate-400 overflow-x-auto whitespace-pre-wrap font-sans bg-slate-50 dark:bg-slate-900 p-2 rounded border border-slate-200/20 max-h-[120px]">
                      {email.body}
                    </pre>
                  </div>
                ))}
                {(stats?.emailLogs || []).length === 0 && (
                  <p className="text-slate-400 text-xs text-center py-12">
                    No emails dispatched yet. New bookings, status updates, and Contact Us messages appear here automatically.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Service Bookings & Completion Control */}
      <div className="glass-card rounded-2xl p-6 shadow-sm mt-8 border border-slate-200/40 dark:border-white/10">
        <div className="flex items-center justify-between gap-4 border-b pb-4 border-slate-200/40 dark:border-white/10 mb-6">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="font-bold text-slate-800 dark:text-white text-base">Service Bookings & Completion Control</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Monitor all bookings, payment statuses, and control job progress</p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadStats}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-lg transition-all cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-white/5 text-slate-400 font-bold uppercase tracking-wider">
                <th className="p-3">Booking</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Specialist</th>
                <th className="p-3">Service & Slot</th>
                <th className="p-3">Total & Payment</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Admin Action</th>
              </tr>
            </thead>
            <tbody>
              {sortedBookings.map((book: any) => (
                <tr key={book.id} className="border-b border-slate-100/50 dark:border-white/5 hover:bg-slate-50/50 dark:hover:bg-white/5 transition-colors">
                  <td className="p-3 font-mono font-bold text-blue-500">#{book.id}</td>
                  <td className="p-3">
                    <div className="flex flex-col">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{book.customerName}</span>
                      {book.customerEmail && (
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">{book.customerEmail}</span>
                      )}
                      {book.customerPhone && (
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">{book.customerPhone}</span>
                      )}
                    </div>
                  </td>
                  <td className="p-3">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">{book.professionalName}</span>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-col gap-1">
                      <span className="bg-slate-100 dark:bg-slate-900 px-2 py-0.5 rounded font-medium text-slate-600 dark:text-slate-400 self-start">
                        {book.serviceCategory}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {book.bookingDate} • {book.bookingTime}
                      </span>
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400">
                        ${Number(book.totalPrice || 0).toFixed(2)}
                      </span>
                      <span className="text-[10px] uppercase font-mono text-slate-400">
                        {book.paymentMethod || "UPI"} • {book.paymentStatus || "pending"}
                      </span>
                    </div>
                  </td>
                  <td className="p-3">
                    {book.status === "pending" && (
                      <span className="inline-flex items-center gap-1 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded border border-amber-200/50 dark:border-amber-500/20 font-semibold">Pending</span>
                    )}
                    {(book.status === "confirmed" || book.status === "accepted") && (
                      <span className="inline-flex items-center gap-1 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded border border-blue-200/50 dark:border-blue-500/20 font-semibold">Accepted</span>
                    )}
                    {book.status === "work_done" && (
                      <span className="inline-flex items-center gap-1 bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 px-2 py-0.5 rounded border border-purple-200/50 dark:border-purple-500/20 font-bold animate-pulse">Work Done</span>
                    )}
                    {book.status === "completed" && (
                      <span className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded border border-emerald-200/50 dark:border-emerald-500/20 font-semibold">Completed</span>
                    )}
                    {book.status === "cancelled" && (
                      <span className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/40 text-rose-500 px-2 py-0.5 rounded border border-rose-200/50 dark:border-rose-500/20 font-semibold">Cancelled</span>
                    )}
                  </td>
                  <td className="p-3 text-right">
                    {book.status === "pending" ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateBookingStatus(book.id, "accepted")}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-[10px] transition-all cursor-pointer"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateBookingStatus(book.id, "cancelled")}
                          className="px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 font-bold rounded-lg text-[10px] border border-rose-500/20 transition-all cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : book.status === "accepted" || book.status === "confirmed" ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateBookingStatus(book.id, "completed")}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[10px] transition-all cursor-pointer"
                        >
                          Complete
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateBookingStatus(book.id, "cancelled")}
                          className="px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 font-bold rounded-lg text-[10px] border border-rose-500/20 transition-all cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : book.status === "work_done" ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateBookingStatus(book.id, "completed")}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-all active:scale-95 shadow-sm text-[10px] cursor-pointer"
                      >
                        Approve & Complete
                      </button>
                    ) : book.status === "completed" ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓ Approved</span>
                    ) : (
                      <span className="text-rose-400 font-semibold">Cancelled</span>
                    )}
                  </td>
                </tr>
              ))}
              {sortedBookings.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 italic">No bookings recorded on the platform yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Supabase Database Integration Dashboard */}
      <div className="glass-card rounded-2xl p-6 shadow-sm mt-8 border border-slate-200/40 dark:border-white/10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4 border-slate-200/40 dark:border-white/10 mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/30 rounded-xl">
              <Database className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 dark:text-white text-base">Supabase Live Database Sync</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Real-time cloud sync status for users, bookings, tickets, audit logs, and email logs</p>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={loadDbStatus}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-lg transition-all active:scale-95 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Status
            </button>
            {dbStatus?.configured && (
              <button
                type="button"
                onClick={handleSync}
                disabled={isSyncing || dbStatus?.reachable === false}
                title={dbStatus?.reachable === false ? "Fix SUPABASE_URL in Secrets before syncing" : "Sync local records to Supabase"}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                {isSyncing ? "Syncing..." : "Sync Local Seeds"}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200/20">
            <span className="text-[10px] text-slate-400 uppercase tracking-widest font-bold block mb-1">Integration Status</span>
            {dbStatus?.connectionOk ? (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Connected</span>
              </div>
            ) : dbStatus?.configured ? (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Credentials Set</span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-400"></span>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Missing Credentials</span>
              </div>
            )}
            <p className="text-xs text-slate-500 mt-2 break-all">
              {dbStatus?.configured
                ? `Target URL: ${dbStatus.url}`
                : "Add SUPABASE_URL and SUPABASE_ANON_KEY in Secrets to enable cloud sync."}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200/20">
            <span className="text-[10px] text-slate-400 uppercase tracking-widest font-bold block mb-1">Database Schema Health</span>
            {dbStatus?.connectionOk ? (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Schema Active</span>
              </div>
            ) : dbStatus?.configured && dbStatus?.reachable === false ? (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Host Unreachable</span>
              </div>
            ) : dbStatus?.configured && String(dbStatus?.error || "").toLowerCase().includes("row-level security") ? (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">RLS Blocking Writes</span>
              </div>
            ) : dbStatus?.configured ? (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Tables / Sync Issue</span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-400"></span>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Inactive</span>
              </div>
            )}
            <p className="text-xs text-slate-500 mt-2">
              {dbStatus?.connectionOk
                ? "All 5 tables (users, bookings, support_tickets, audit_logs, email_logs) verified & writable!"
                : dbStatus?.configured && dbStatus?.reachable === false
                  ? "Cannot reach SUPABASE_URL. Update the 20-character Project URL in Secrets (local persistence remains active)."
                  : dbStatus?.configured
                    ? "Run the SQL setup script below in your Supabase SQL Editor to create tables and disable RLS."
                    : "Tables will be verified once credentials are configured."}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200/20">
            <span className="text-[10px] text-slate-400 uppercase tracking-widest font-bold block mb-1">Live Row Statistics</span>
            <div className="grid grid-cols-5 gap-1.5 mt-1">
              <div className="text-center bg-white/50 dark:bg-slate-950/30 p-1.5 rounded border border-slate-200/10">
                <span className="text-[9px] text-slate-400 uppercase font-mono block">Users</span>
                <span className="text-sm font-extrabold text-slate-800 dark:text-white">{dbStatus?.counts?.users || 0}</span>
              </div>
              <div className="text-center bg-white/50 dark:bg-slate-950/30 p-1.5 rounded border border-slate-200/10">
                <span className="text-[9px] text-slate-400 uppercase font-mono block">Book</span>
                <span className="text-sm font-extrabold text-slate-800 dark:text-white">{dbStatus?.counts?.bookings || 0}</span>
              </div>
              <div className="text-center bg-white/50 dark:bg-slate-950/30 p-1.5 rounded border border-slate-200/10">
                <span className="text-[9px] text-slate-400 uppercase font-mono block">Msg</span>
                <span className="text-sm font-extrabold text-slate-800 dark:text-white">{dbStatus?.counts?.supportTickets || 0}</span>
              </div>
              <div className="text-center bg-white/50 dark:bg-slate-950/30 p-1.5 rounded border border-slate-200/10">
                <span className="text-[9px] text-slate-400 uppercase font-mono block">Audit</span>
                <span className="text-sm font-extrabold text-slate-800 dark:text-white">{dbStatus?.counts?.auditLogs || 0}</span>
              </div>
              <div className="text-center bg-white/50 dark:bg-slate-950/30 p-1.5 rounded border border-slate-200/10">
                <span className="text-[9px] text-slate-400 uppercase font-mono block">Email</span>
                <span className="text-sm font-extrabold text-slate-800 dark:text-white">{dbStatus?.counts?.emailLogs || 0}</span>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-1.5">Counts of synchronized live rows inside Supabase.</p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between bg-slate-100/60 dark:bg-slate-950/40 p-3 rounded-xl border border-slate-200/20">
            <div className="space-y-0.5">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1">
                Supabase SQL Setup Instructions
              </span>
              <p className="text-[11px] text-slate-500">Copy the schema code below, open your Supabase SQL Editor, paste and click 'Run'.</p>
            </div>
            <button
              type="button"
              onClick={() => copyToClipboard(dbStatus?.sqlSchema || "")}
              className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-all active:scale-95 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              {copied ? "Copied!" : "Copy SQL Code"}
            </button>
          </div>

          <div className="relative">
            <pre className="p-4 rounded-xl bg-slate-950 text-slate-300 font-mono text-xs overflow-x-auto max-h-[160px] border border-slate-800/80 leading-relaxed select-all">
              {dbStatus?.sqlSchema || "Loading SQL schema instructions..."}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
