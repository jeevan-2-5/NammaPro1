import React, { useState, useEffect, useMemo } from "react";
import { fetchApi } from "../lib/api";
import { Booking, ProfessionalProfile } from "../types";
import { CATEGORIES, CITIES } from "../data";
import {
  Award, Briefcase, Plus, DollarSign, Eye, CheckCircle2, Clock,
  TrendingUp, RefreshCw, Send, ShieldCheck, Activity, X
} from "lucide-react";

interface ProfessionalDashboardProps {
  user: any;
}

export default function ProfessionalDashboard({ user }: ProfessionalDashboardProps) {
  const [profile, setProfile] = useState<ProfessionalProfile | null>(null);
  const [jobs, setJobs] = useState<Booking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [newSkill, setNewSkill] = useState("");
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [isSubmittingApp, setIsSubmittingApp] = useState(false);
  const [isEditingPending, setIsEditingPending] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Application form state
  const [appName, setAppName] = useState(user?.name || "");
  const [appPhone, setAppPhone] = useState(user?.phone || "");
  const [appCategory, setAppCategory] = useState(CATEGORIES[0]?.id || "cleaning");
  const [appTitle, setAppTitle] = useState("");
  const [appCity, setAppCity] = useState(CITIES[0] || "Bengaluru");
  const [appRate, setAppRate] = useState("35");
  const [appExp, setAppExp] = useState("3");
  const [appSkills, setAppSkills] = useState("");
  const [appBio, setAppBio] = useState("");

  useEffect(() => {
    loadProData();
  }, [user?.id]);

  const showNotice = (type: "success" | "error", text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const loadProData = async () => {
    try {
      setIsLoading(true);
      const [meRes, allJobs] = await Promise.all([
        fetchApi("/api/professionals/me"),
        fetchApi("/api/bookings").catch(() => [])
      ]);
      const matched: ProfessionalProfile | null = meRes?.profile || null;
      setProfile(matched);
      if (matched) {
        setAppName(matched.name || user?.name || "");
        setAppCategory(matched.category || "cleaning");
        setAppTitle(matched.title || "");
        setAppCity(matched.city || "Bengaluru");
        setAppRate(String(matched.hourlyRate || 35));
        setAppExp(String(matched.experienceYears || 2));
        setAppSkills((matched.skills || []).join(", "));
        setAppBio(matched.bio || "");
      }
      setJobs(Array.isArray(allJobs) ? allJobs : []);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleApplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appName.trim() || !appTitle.trim()) {
      showNotice("error", "Please enter your full name and professional title.");
      return;
    }

    setIsSubmittingApp(true);
    try {
      const res = await fetchApi("/api/professionals/apply", {
        method: "POST",
        body: JSON.stringify({
          name: appName.trim(),
          phone: appPhone.trim(),
          category: appCategory,
          title: appTitle.trim(),
          city: appCity,
          hourlyRate: Number(appRate) || 30,
          experienceYears: Number(appExp) || 1,
          skills: appSkills,
          bio: appBio.trim()
        })
      });
      setProfile(res.profile);
      setIsEditingPending(false);
      showNotice("success", res.message || "Application submitted to Admin for approval!");
    } catch (err: any) {
      showNotice("error", err?.message || "Failed to submit application. Please retry.");
    } finally {
      setIsSubmittingApp(false);
    }
  };

  const handleUpdateStatus = async (bookingId: string, status: string) => {
    try {
      await fetchApi(`/api/bookings/${bookingId}/status`, {
        method: "PUT",
        body: JSON.stringify({ status })
      });
      showNotice("success", `Booking #${bookingId} marked as ${status.replace("_", " ")}.`);
      loadProData();
    } catch {
      showNotice("error", "Error updating job status.");
    }
  };

  const handleAddSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !newSkill.trim()) return;
    try {
      const res = await fetchApi("/api/professionals/me/skills", {
        method: "POST",
        body: JSON.stringify({ skill: newSkill.trim() })
      });
      setProfile((prev) => (prev ? { ...prev, skills: res.skills } : null));
      setNewSkill("");
      showNotice("success", "Skill added to your portfolio.");
    } catch {
      showNotice("error", "Could not save skill.");
    }
  };

  const handleWithdraw = () => {
    if (!profile || profile.analytics.totalEarnings <= 0) return;
    setIsWithdrawing(true);

    setTimeout(() => {
      const withdrawn = profile.analytics.totalEarnings;
      setProfile((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          analytics: {
            ...prev.analytics,
            totalEarnings: 0
          }
        };
      });
      setIsWithdrawing(false);
      showNotice("success", `Withdrawal initiated for $${withdrawn.toFixed(2)} to your linked account.`);
    }, 1200);
  };

  const myJobs = useMemo(() => {
    if (!profile) return [];
    return [...jobs]
      .filter((j) => j.professionalId === profile.id)
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [jobs, profile]);

  if (isLoading) {
    return (
      <div className="p-12 text-center text-slate-400 glass-card rounded-2xl border border-slate-200/40 dark:border-white/10 max-w-md mx-auto my-8">
        <Activity className="w-8 h-8 animate-spin mx-auto mb-3 text-blue-500" />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Loading Professional Center...</p>
      </div>
    );
  }

  // First-time Professional Application Form (or editing pending application)
  if (!profile || isEditingPending) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        {notice && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
              notice.type === "success"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-300"
                : "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300"
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
        )}

        <div className="glass-card rounded-3xl p-6 sm:p-8 border border-slate-200/50 dark:border-white/10 shadow-xl space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200/40 dark:border-white/10 pb-5">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-emerald-500/10 text-emerald-500 rounded-2xl">
                <Briefcase className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {profile ? "Update Your Professional Application" : "Apply as a NammaPro Professional"}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Submit your service details for Master Admin approval. Once approved, customers can discover and book you in Experts.
                </p>
              </div>
            </div>
            {profile && (
              <button
                type="button"
                onClick={() => setIsEditingPending(false)}
                className="text-xs font-bold text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>

          <form onSubmit={handleApplySubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Full Name *</label>
                <input
                  type="text"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="e.g. Rajesh Kumar"
                  className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Phone Number *</label>
                <input
                  type="tel"
                  value={appPhone}
                  onChange={(e) => setAppPhone(e.target.value)}
                  placeholder="e.g. +91 98765 43210"
                  className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Service Category *</label>
                <select
                  value={appCategory}
                  onChange={(e) => setAppCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id} className="bg-white dark:bg-slate-900">
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Service City *</label>
                <select
                  value={appCity}
                  onChange={(e) => setAppCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
                >
                  {CITIES.map((city) => (
                    <option key={city} value={city} className="bg-white dark:bg-slate-900">
                      {city}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Professional Headline / Title *</label>
              <input
                type="text"
                value={appTitle}
                onChange={(e) => setAppTitle(e.target.value)}
                placeholder="e.g. Certified Master Electrician & Panel Specialist"
                className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Hourly Rate ($ USD) *</label>
                <input
                  type="number"
                  min="5"
                  max="500"
                  value={appRate}
                  onChange={(e) => setAppRate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Years of Experience *</label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  value={appExp}
                  onChange={(e) => setAppExp(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Key Skills (comma separated)</label>
              <input
                type="text"
                value={appSkills}
                onChange={(e) => setAppSkills(e.target.value)}
                placeholder="e.g. Circuit Repair, Smart Switch Installation, Safety Inspection"
                className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Professional Bio & Experience Summary *</label>
              <textarea
                rows={3}
                value={appBio}
                onChange={(e) => setAppBio(e.target.value)}
                placeholder="Describe your training, certifications, and why customers love working with you..."
                className="w-full px-3.5 py-2.5 bg-white/60 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 text-sm border border-slate-200/60 dark:border-white/10 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-emerald-500"
                required
              />
            </div>

            <button
              id="pro-apply-submit-btn"
              type="submit"
              disabled={isSubmittingApp}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-extrabold text-sm shadow-lg shadow-emerald-600/20 transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmittingApp ? "Submitting Application..." : "Submit Application for Admin Approval"}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
            notice.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-300"
              : "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300"
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Pending Approval or Verified Live Status Banner */}
      {!profile.isVerified ? (
        <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Clock className="w-6 h-6 text-amber-500 shrink-0 mt-0.5 animate-pulse" />
            <div>
              <h3 className="font-bold text-sm text-amber-600 dark:text-amber-300">
                Application Pending Admin Approval
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                Your application as <strong>{profile.title}</strong> in <strong>{profile.city}</strong> has been sent to NammaPro Admin. Once approved, you will automatically appear in the Experts section so customers can book you.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsEditingPending(true)}
              className="px-3.5 py-2 rounded-xl bg-white/70 dark:bg-slate-900 border border-slate-200/50 dark:border-white/10 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-white cursor-pointer"
            >
              Edit Application
            </button>
            <button
              type="button"
              onClick={loadProData}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Status
            </button>
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0" />
            <span>
              <strong>Verified Professional Center:</strong> Your profile is live in the Experts directory ({profile.city}) and ready to receive customer bookings.
            </span>
          </div>
          <button
            type="button"
            onClick={loadProData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-600 dark:text-emerald-300 text-xs font-bold self-start sm:self-auto cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Jobs
          </button>
        </div>
      )}

      {/* Analytics Counter Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="glass-card bg-slate-900/60 dark:bg-slate-950/65 text-white p-6 rounded-2xl shadow-sm border border-slate-200/40 dark:border-white/10 flex flex-col justify-between relative overflow-hidden backdrop-blur-xl">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">Withdrawable Revenue</p>
              <h3 className="text-3xl font-mono font-extrabold text-emerald-400">${profile.analytics.totalEarnings.toFixed(2)}</h3>
            </div>
            <div className="p-2.5 bg-white/10 rounded-xl">
              <DollarSign className="w-5 h-5 text-emerald-400" />
            </div>
          </div>
          <button
            id="withdraw-revenue-btn"
            onClick={handleWithdraw}
            disabled={profile.analytics.totalEarnings <= 0 || isWithdrawing}
            className="w-full mt-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-bold rounded-xl text-xs shadow-md transition-all active:scale-98 cursor-pointer"
          >
            {isWithdrawing ? "Processing wire..." : "Withdraw Funds Instantly"}
          </button>
        </div>

        <div className="glass-card rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">Jobs Completed</p>
              <h3 className="text-3xl font-mono font-extrabold text-slate-800 dark:text-white">{profile.analytics.completedJobs}</h3>
            </div>
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/30 rounded-xl">
              <Briefcase className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-4 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500" /> Active Bookings: {myJobs.length}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">Hourly Rate</p>
              <h3 className="text-3xl font-mono font-extrabold text-slate-800 dark:text-white">${profile.hourlyRate}/hr</h3>
            </div>
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/30 rounded-xl">
              <Eye className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-4">
            City Hub: <strong>{profile.city}</strong>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">Customer Rating</p>
              <h3 className="text-3xl font-mono font-extrabold text-slate-800 dark:text-white">{profile.rating} / 5</h3>
            </div>
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/30 rounded-xl">
              <Award className="w-5 h-5 text-yellow-500" />
            </div>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-4">
            From {profile.reviewCount} verified customers
          </div>
        </div>
      </div>

      {/* Main Grid split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Profile Details & Skills Configurator */}
        <div className="glass-card rounded-2xl p-6 shadow-sm space-y-6">
          <div className="flex items-center gap-4 border-b pb-4 border-slate-200/40 dark:border-white/10">
            <img
              src={profile.avatar}
              alt={profile.name}
              className="w-14 h-14 rounded-full object-cover border border-slate-200/40 dark:border-white/10"
            />
            <div>
              <h4 className="font-bold text-slate-800 dark:text-white">{profile.name}</h4>
              <p className="text-xs text-blue-600 dark:text-blue-400 font-semibold">{profile.title}</p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-400 dark:text-slate-500 tracking-wider mb-2">My Bio</label>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed bg-white/45 dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200/50 dark:border-white/10">
              {profile.bio}
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-400 dark:text-slate-500 tracking-wider mb-2">My Premium Skills</label>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {(profile.skills.length > 0 ? profile.skills : ["General Servicing"]).map((s, idx) => (
                <span key={idx} className="bg-white/50 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/10 text-[11px] font-semibold px-2.5 py-1 rounded-md text-slate-600 dark:text-slate-300 shadow-sm">
                  {s}
                </span>
              ))}
            </div>
            <form onSubmit={handleAddSkill} className="flex gap-2">
              <input
                id="add-skill-input"
                type="text"
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                placeholder="Add a skill..."
                className="flex-1 px-3 py-1.5 bg-white/45 dark:bg-slate-900/60 text-slate-800 dark:text-slate-100 text-xs border border-slate-200/50 dark:border-white/10 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <button
                id="add-skill-btn"
                type="submit"
                className="bg-blue-600 hover:bg-blue-700 text-white p-1.5 rounded-lg active:scale-95 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="pt-4 border-t border-slate-200/40 dark:border-white/10 flex items-center justify-between text-xs text-slate-500">
            <span>Admin Verification:</span>
            {profile.isVerified ? (
              <span className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Approved & Live
              </span>
            ) : (
              <span className="font-semibold text-amber-500 animate-pulse">● Pending Admin Review</span>
            )}
          </div>
        </div>

        {/* Live Active Job Feeds */}
        <div className="lg:col-span-2 glass-card rounded-2xl p-6 shadow-sm">
          <div className="flex justify-between items-center border-b pb-4 border-slate-200/40 dark:border-white/10 mb-6">
            <div>
              <h3 className="font-bold text-slate-800 dark:text-white">Customer Bookings & Jobs Feed</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Accept incoming bookings, mark work done, and track payouts</p>
            </div>
          </div>

          <div className="space-y-4">
            {myJobs.map((job) => (
              <div key={job.id} className="border border-slate-200/40 dark:border-white/10 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white/45 dark:bg-slate-950/20 shadow-sm">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold font-mono text-blue-500 dark:text-blue-400">#{job.id}</span>
                    {job.status === "pending" && <span className="bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 text-[10px] font-semibold px-2 py-0.5 rounded border border-amber-200/50 dark:border-amber-500/20">New Booking Request</span>}
                    {(job.status === "confirmed" || job.status === "accepted") && <span className="bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 text-[10px] font-semibold px-2 py-0.5 rounded border border-blue-200/50 dark:border-blue-500/20">Accepted</span>}
                    {job.status === "work_done" && <span className="bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 text-[10px] font-semibold px-2 py-0.5 rounded border border-purple-200/50 dark:border-purple-500/20">Work Done (Awaiting Completion)</span>}
                    {job.status === "completed" && <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold px-2 py-0.5 rounded border border-emerald-200/50 dark:border-emerald-500/20">Completed</span>}
                    {job.status === "cancelled" && <span className="bg-rose-50 dark:bg-rose-950/40 text-rose-500 text-[10px] font-semibold px-2 py-0.5 rounded border border-rose-500/20">Cancelled</span>}
                  </div>
                  <h4 className="font-bold text-slate-800 dark:text-white text-sm">{job.serviceCategory}</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-500">
                    <div>📅 Slot: <strong className="text-slate-700 dark:text-slate-300">{job.bookingDate} • {job.bookingTime}</strong></div>
                    <div>👤 Customer: <strong className="text-slate-700 dark:text-slate-300">{job.customerName}</strong></div>
                    <div className="md:col-span-2">📍 Address: <span className="text-slate-700 dark:text-slate-300">{job.address}</span></div>
                    {job.instructions && <div className="md:col-span-2 text-blue-500 dark:text-blue-400">📝 Notes: "{job.instructions}"</div>}
                  </div>
                </div>

                <div className="flex md:flex-col gap-2 w-full md:w-auto justify-end">
                  {job.status === "pending" && (
                    <button
                      id={`job-accept-btn-${job.id}`}
                      onClick={() => handleUpdateStatus(job.id, "accepted")}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                    >
                      Accept Job
                    </button>
                  )}
                  {(job.status === "confirmed" || job.status === "accepted") && (
                    <button
                      id={`job-work-done-btn-${job.id}`}
                      onClick={() => handleUpdateStatus(job.id, "work_done")}
                      className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                    >
                      Mark Work Done
                    </button>
                  )}
                  {job.status === "work_done" && (
                    <span className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 bg-purple-500/10 border border-purple-500/25 px-2.5 py-1.5 rounded-lg text-center">
                      Awaiting Admin Approval
                    </span>
                  )}
                  {job.status === "completed" && (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 rounded-lg text-center">
                      ✓ Paid & Completed
                    </span>
                  )}
                  <div className="text-right text-xs mt-1">
                    Payout: <strong className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">${job.price}</strong>
                  </div>
                </div>
              </div>
            ))}
            {myJobs.length === 0 && (
              <p className="text-center text-slate-400 dark:text-slate-500 text-xs py-8">
                {profile.isVerified
                  ? "No customer bookings assigned yet. Customers can now book you from the Experts section!"
                  : "Once Admin approves your profile, customer bookings will appear right here."}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
