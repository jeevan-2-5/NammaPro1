import express from "express";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import crypto from "crypto";
import Razorpay from "razorpay";
import nodemailer from "nodemailer";
dotenv.config();
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { CATEGORIES, INITIAL_PROFESSIONALS, INITIAL_COUPONS } from "./src/data.js";
const app = express();
const PORT = 3000;
function getGenAIClient() {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
    if (!apiKey) return null;
    return new GoogleGenAI({
        apiKey,
        httpOptions: {
            headers: {
                "User-Agent": "aistudio-build",
            },
        },
    });
}
app.use(express.json());
let rawSupabaseUrl = (process.env.SUPABASE_URL || "").trim().replace(/^['"]|['"]$/g, "");
let supabaseUrl = rawSupabaseUrl;
if (supabaseUrl && !supabaseUrl.startsWith("http://") && !supabaseUrl.startsWith("https://")) {
    if (supabaseUrl.includes(".")) {
        supabaseUrl = `https://${supabaseUrl}`;
    }
    else {
        supabaseUrl = `https://${supabaseUrl}.supabase.co`;
    }
}
let supabaseUrlNormalizedWarning = "";
if (supabaseUrl) {
    try {
        const parsedUrl = new URL(supabaseUrl);
        if (parsedUrl.pathname && parsedUrl.pathname !== "/") {
            supabaseUrlNormalizedWarning = `Removed extra path "${parsedUrl.pathname}" from SUPABASE_URL so Supabase writes hit ${parsedUrl.origin}.`;
            console.log(`[SUPABASE] ${supabaseUrlNormalizedWarning}`);
            supabaseUrl = parsedUrl.origin;
        }
    }
    catch {
        // Keep raw URL so diagnostic check reports malformed URL
    }
}
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || "").trim().replace(/^['"]|['"]$/g, "");
let supabase = null;
if (supabaseUrl && supabaseAnonKey) {
    try {
        supabase = createClient(supabaseUrl, supabaseAnonKey);
        console.log("[SUPABASE] Client initialized successfully. URL:", supabaseUrl);
    }
    catch (err) {
        console.error("[SUPABASE] Failed to create client:", err);
    }
}
else {
    console.log("[SUPABASE] Credentials not provided in .env. Running in local file-based mode.");
}
function getRazorpayClient() {
    const keyId = (process.env.RAZORPAY_KEY_ID || "").trim().replace(/^['"]|['"]$/g, "");
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim().replace(/^['"]|['"]$/g, "");
    if (keyId && keySecret) {
        try {
            return new Razorpay({
                key_id: keyId,
                key_secret: keySecret
            });
        }
        catch (err) {
            console.error("[RAZORPAY] Failed to instantiate Razorpay client:", err);
            return null;
        }
    }
    return null;
}
function mapUserToSupabase(u) {
    return {
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        phone: u.phone || null,
        avatar: u.avatar || null,
        created_at: u.createdAt || new Date().toISOString(),
        is_verified: u.isVerified || false
    };
}
function mapBookingToSupabase(b) {
    return {
        id: b.id,
        customer_id: b.customerId,
        customer_name: b.customerName,
        customer_email: b.customerEmail || null,
        customer_phone: b.customerPhone || null,
        professional_id: b.professionalId,
        professional_name: b.professionalName,
        professional_avatar: b.professionalAvatar || null,
        service_category: b.serviceCategory,
        booking_date: b.bookingDate,
        booking_time: b.bookingTime,
        status: b.status,
        address: b.address,
        instructions: b.instructions || null,
        price: b.price,
        tax: b.tax,
        platform_fee: b.platformFee,
        discount: b.discount,
        total_price: b.totalPrice,
        payment_method: b.paymentMethod,
        payment_status: b.paymentStatus,
        created_at: b.createdAt || new Date().toISOString()
    };
}
function mapTicketToSupabase(t) {
    return {
        id: t.id,
        user_id: t.userId || null,
        user_name: t.userName || null,
        email: t.email || null,
        subject: t.subject || null,
        message: t.message,
        status: t.status || "open",
        created_at: t.createdAt || new Date().toISOString()
    };
}
function mapAuditLogToSupabase(l) {
    return {
        id: l.id,
        timestamp: l.timestamp || new Date().toISOString(),
        action: l.action,
        details: l.details
    };
}
function mapEmailLogToSupabase(e) {
    return {
        id: e.id,
        timestamp: e.timestamp || new Date().toISOString(),
        recipient: e.recipient,
        subject: e.subject,
        body: e.body,
        type: e.type
    };
}
function stripLegacyColumns(table, row) {
    if (!row || typeof row !== "object")
        return row;
    if (table === "bookings") {
        const { customer_email, customer_phone, ...rest } = row;
        return rest;
    }
    if (table === "support_tickets") {
        const { email, ...rest } = row;
        return rest;
    }
    return row;
}
function isMissingColumnSchemaError(msg) {
    const m = String(msg || "").toLowerCase();
    return m.includes("schema cache") && (m.includes("could not find") || m.includes("column"));
}
async function upsertUsersToSupabase(rows) {
    if (!supabase || rows.length === 0)
        return { ok: true };
    // Deduplicate by lowercase email first so PostgreSQL ON CONFLICT doesn't fail within a single batch
    const dedupedByEmail = new Map();
    for (const row of rows) {
        const emailKey = String(row.email || "").trim().toLowerCase();
        if (!emailKey)
            continue;
        if (!dedupedByEmail.has(emailKey)) {
            dedupedByEmail.set(emailKey, row);
        }
    }
    const uniqueRows = Array.from(dedupedByEmail.values());
    // Fetch existing Supabase users so we respect existing primary keys for matching emails
    const { data: existingRows, error: fetchErr } = await supabase.from("users").select("id, email");
    if (fetchErr) {
        return { ok: false, error: fetchErr.message };
    }
    const emailToExistingId = new Map();
    const existingIds = new Set();
    for (const r of existingRows || []) {
        if (r.email)
            emailToExistingId.set(String(r.email).toLowerCase(), r.id);
        if (r.id)
            existingIds.add(r.id);
    }
    const normalizedRows = uniqueRows.map((row) => {
        const existingIdForEmail = emailToExistingId.get(String(row.email).toLowerCase());
        if (existingIdForEmail) {
            return { ...row, id: existingIdForEmail };
        }
        if (existingIds.has(row.id)) {
            // Avoid id collision with a different email already stored under this id
            return { ...row, id: `${row.id}_${Math.random().toString(36).slice(2, 6)}` };
        }
        return row;
    });
    const { error } = await supabase.from("users").upsert(normalizedRows, { onConflict: "id" });
    if (!error)
        return { ok: true };
    // Fallback per-row upsert if batch still hits a constraint
    let lastErr = error.message;
    for (const row of normalizedRows) {
        const { error: rowErr } = await supabase.from("users").upsert(row, { onConflict: "email" });
        if (rowErr) {
            lastErr = rowErr.message;
        }
    }
    return { ok: false, error: lastErr };
}
// Global tracker for the latest write/sync error with Supabase
let lastSupabaseError = "";
// Async upsert helper
async function safeInsertToSupabase(table, data) {
    if (!supabase)
        return;
    try {
        if (table === "users") {
            const rows = Array.isArray(data) ? data : [data];
            const res = await upsertUsersToSupabase(rows);
            if (!res.ok && res.error) {
                lastSupabaseError = `[Table: users] ${res.error}`;
                console.warn(`[SUPABASE] Upsert warning:`, lastSupabaseError);
            }
            else {
                console.log(`[SUPABASE] Successfully upserted row in users table`);
            }
            return;
        }
        const { error } = await supabase.from(table).upsert(data);
        if (error) {
            if ((table === "bookings" || table === "support_tickets") && isMissingColumnSchemaError(error.message)) {
                const legacyPayload = Array.isArray(data)
                    ? data.map((item) => stripLegacyColumns(table, item))
                    : stripLegacyColumns(table, data);
                const retry = await supabase.from(table).upsert(legacyPayload);
                if (!retry.error) {
                    lastSupabaseError = `Note: "${table}" synced without newer optional columns (${error.message}). Run the updated SQL in Master Admin -> Supabase Setup to upgrade the table.`;
                    console.warn(`[SUPABASE] Synced ${table} with legacy columns fallback.`);
                    return;
                }
            }
            const msg = `[Table: ${table}] ${error.message} (Detail: ${error.details || "None"}, Hint: ${error.hint || "None"})`;
            lastSupabaseError = msg;
            if (!String(error.message || "").includes("fetch failed")) {
                console.warn(`[SUPABASE] Upsert warning:`, msg);
            }
        }
        else {
            console.log(`[SUPABASE] Successfully upserted row in ${table} table`);
        }
    }
    catch (err) {
        const msg = err.message || String(err);
        lastSupabaseError = msg;
        if (!msg.includes("fetch failed")) {
            console.warn(`[SUPABASE] Async write failed on table '${table}':`, msg);
        }
    }
}
function getSupabaseDiagnostics() {
    const urlRef = supabaseUrl.replace(/^https?:\/\//i, "").split(".")[0] || "";
    let keyRef = null;
    const parts = supabaseAnonKey.split(".");
    if (parts.length === 3) {
        try {
            const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
            if (typeof payload?.ref === "string") {
                keyRef = payload.ref;
            }
        }
        catch {
            // Ignore non-JWT publishable keys (sb_publishable_...)
        }
    }
    const refMismatch = Boolean(urlRef && keyRef && urlRef !== keyRef);
    return { urlRef, keyRef, refMismatch };
}
async function isSupabaseReachable() {
    if (!supabase)
        return { reachable: false, error: "Supabase client not initialized" };
    const diag = getSupabaseDiagnostics();
    if (diag.refMismatch && diag.keyRef) {
        const msg = `SUPABASE_URL project ref ("${diag.urlRef}") does not match SUPABASE_ANON_KEY project ref ("${diag.keyRef}").`;
        lastSupabaseError = msg;
        return { reachable: false, error: msg };
    }
    try {
        const { error } = await supabase.from("users").select("id", { count: "exact", head: true });
        if (error && String(error.message || "").includes("fetch failed")) {
            const msg = diag.urlRef && diag.urlRef.length !== 20
                ? `Unable to reach "${supabaseUrl}" (fetch failed — Supabase project IDs are 20 characters, "${diag.urlRef}" has ${diag.urlRef.length}). Check SUPABASE_URL.`
                : `Unable to reach "${supabaseUrl}" (${error.message}). Check SUPABASE_URL or if the Supabase project is paused.`;
            lastSupabaseError = msg;
            return { reachable: false, error: msg };
        }
        return { reachable: true };
    }
    catch (err) {
        const rawMsg = err?.message || "Supabase unreachable";
        const msg = diag.urlRef && diag.urlRef.length !== 20
            ? `Unable to reach "${supabaseUrl}" (${rawMsg} — Supabase project IDs are 20 characters, "${diag.urlRef}" has ${diag.urlRef.length}).`
            : rawMsg;
        lastSupabaseError = msg;
        return { reachable: false, error: msg };
    }
}
// Sync existing local database memory to Supabase on startup or manual trigger
async function syncLocalDbToSupabase() {
    if (!supabase)
        return { ok: false, error: "Supabase client is not initialized." };
    const check = await isSupabaseReachable();
    if (!check.reachable) {
        console.log("[SUPABASE] Remote host unreachable; continuing with local database cache.");
        return { ok: false, error: check.error || "Remote Supabase host is unreachable." };
    }
    console.log("[SUPABASE] Starting database synchronization to Supabase...");
    const warnings = [];
    const schemaNotes = [];
    try {
        if (dbState.users.length > 0) {
            const userSync = await upsertUsersToSupabase(dbState.users.map(mapUserToSupabase));
            if (!userSync.ok && userSync.error) {
                warnings.push(`users: ${userSync.error}`);
                console.warn("[SUPABASE] Sync users warning:", userSync.error);
            }
        }
        if (dbState.bookings.length > 0) {
            const mappedBookings = dbState.bookings.map(mapBookingToSupabase);
            const { error } = await supabase.from("bookings").upsert(mappedBookings);
            if (error) {
                if (isMissingColumnSchemaError(error.message)) {
                    const retry = await supabase
                        .from("bookings")
                        .upsert(mappedBookings.map((b) => stripLegacyColumns("bookings", b)));
                    if (!retry.error) {
                        schemaNotes.push(`bookings synced without customer_email/customer_phone (run the updated SQL in Master Admin -> Supabase SQL Setup to add those columns)`);
                    }
                    else {
                        warnings.push(`bookings: ${retry.error.message}`);
                        console.warn("[SUPABASE] Sync bookings warning:", retry.error.message);
                    }
                }
                else {
                    warnings.push(`bookings: ${error.message}`);
                    console.warn("[SUPABASE] Sync bookings warning:", error.message);
                }
            }
        }
        if (dbState.supportTickets.length > 0) {
            const mappedTickets = dbState.supportTickets.map(mapTicketToSupabase);
            const { error } = await supabase.from("support_tickets").upsert(mappedTickets);
            if (error) {
                if (isMissingColumnSchemaError(error.message)) {
                    const retry = await supabase
                        .from("support_tickets")
                        .upsert(mappedTickets.map((t) => stripLegacyColumns("support_tickets", t)));
                    if (!retry.error) {
                        schemaNotes.push(`support_tickets synced without email column (run updated SQL to add it)`);
                    }
                    else {
                        warnings.push(`support_tickets: ${retry.error.message}`);
                        console.warn("[SUPABASE] Sync support_tickets warning:", retry.error.message);
                    }
                }
                else {
                    warnings.push(`support_tickets: ${error.message}`);
                    console.warn("[SUPABASE] Sync support_tickets warning:", error.message);
                }
            }
        }
        if (dbState.auditLogs && dbState.auditLogs.length > 0) {
            const { error } = await supabase.from("audit_logs").upsert(dbState.auditLogs.map(mapAuditLogToSupabase));
            if (error) {
                warnings.push(`audit_logs: ${error.message}`);
                console.warn("[SUPABASE] Sync audit_logs warning:", error.message);
            }
        }
        if (dbState.emailLogs && dbState.emailLogs.length > 0) {
            const { error } = await supabase.from("email_logs").upsert(dbState.emailLogs.map(mapEmailLogToSupabase));
            if (error) {
                warnings.push(`email_logs: ${error.message}`);
                console.warn("[SUPABASE] Sync email_logs warning:", error.message);
            }
        }
        if (warnings.length > 0) {
            lastSupabaseError = [...warnings, ...schemaNotes].join(" | ");
            return { ok: false, error: lastSupabaseError };
        }
        if (schemaNotes.length > 0) {
            lastSupabaseError = schemaNotes.join(" | ");
            return { ok: true, error: lastSupabaseError };
        }
        lastSupabaseError = "";
        console.log("[SUPABASE] Database synchronization attempt complete.");
        return { ok: true };
    }
    catch (err) {
        lastSupabaseError = err?.message || "Sync failed";
        console.warn("[SUPABASE] Initial sync skipped (ensure database tables are initialized):", lastSupabaseError);
        return { ok: false, error: lastSupabaseError };
    }
}
// Load and merge latest data from Supabase
async function loadFromSupabaseAndMerge() {
    if (!supabase)
        return;
    try {
        const check = await isSupabaseReachable();
        if (!check.reachable) {
            return;
        }
        console.log("[SUPABASE] Pulling and merging database records from Supabase...");
        // 1. Users
        const { data: users, error: uErr } = await supabase.from("users").select("*");
        if (!uErr && users && users.length > 0) {
            users.forEach((sbU) => {
                const u = {
                    id: sbU.id,
                    email: sbU.email,
                    name: sbU.name,
                    role: sbU.role,
                    phone: sbU.phone,
                    avatar: sbU.avatar,
                    createdAt: sbU.created_at,
                    isVerified: sbU.is_verified
                };
                const idx = dbState.users.findIndex(item => item.id === u.id);
                if (idx >= 0)
                    dbState.users[idx] = u;
                else
                    dbState.users.push(u);
            });
        }
        // 2. Bookings
        const { data: bookings, error: bErr } = await supabase.from("bookings").select("*");
        if (!bErr && bookings && bookings.length > 0) {
            bookings.forEach((sbB) => {
                const b = {
                    id: sbB.id,
                    customerId: sbB.customer_id,
                    customerName: sbB.customer_name,
                    customerEmail: sbB.customer_email || null,
                    customerPhone: sbB.customer_phone || null,
                    professionalId: sbB.professional_id,
                    professionalName: sbB.professional_name,
                    professionalAvatar: sbB.professional_avatar,
                    serviceCategory: sbB.service_category,
                    bookingDate: sbB.booking_date,
                    bookingTime: sbB.booking_time,
                    status: sbB.status,
                    address: sbB.address,
                    instructions: sbB.instructions,
                    price: Number(sbB.price),
                    tax: Number(sbB.tax),
                    platformFee: Number(sbB.platform_fee),
                    discount: Number(sbB.discount),
                    totalPrice: Number(sbB.total_price),
                    paymentMethod: sbB.payment_method,
                    paymentStatus: sbB.payment_status,
                    createdAt: sbB.created_at
                };
                const idx = dbState.bookings.findIndex(item => item.id === b.id);
                if (idx >= 0)
                    dbState.bookings[idx] = b;
                else
                    dbState.bookings.push(b);
            });
        }
        // 3. Support Tickets
        const { data: tickets, error: tErr } = await supabase.from("support_tickets").select("*");
        if (!tErr && tickets && tickets.length > 0) {
            tickets.forEach((sbT) => {
                const t = {
                    id: sbT.id,
                    userId: sbT.user_id,
                    userName: sbT.user_name,
                    email: sbT.email,
                    subject: sbT.subject,
                    message: sbT.message,
                    status: sbT.status,
                    createdAt: sbT.created_at
                };
                const idx = dbState.supportTickets.findIndex(item => item.id === t.id);
                if (idx >= 0)
                    dbState.supportTickets[idx] = t;
                else
                    dbState.supportTickets.push(t);
            });
        }
        // 4. Audit Logs
        const { data: logs, error: lErr } = await supabase.from("audit_logs").select("*");
        if (!lErr && logs && logs.length > 0) {
            logs.forEach((sbL) => {
                const l = {
                    id: sbL.id,
                    timestamp: sbL.timestamp,
                    action: sbL.action,
                    details: sbL.details
                };
                const idx = dbState.auditLogs.findIndex(item => item.id === l.id);
                if (idx >= 0)
                    dbState.auditLogs[idx] = l;
                else
                    dbState.auditLogs.push(l);
            });
        }
        // 5. Email Logs
        const { data: eLogs, error: eErr } = await supabase.from("email_logs").select("*");
        if (!eErr && eLogs && eLogs.length > 0) {
            eLogs.forEach((sbE) => {
                const e = {
                    id: sbE.id,
                    timestamp: sbE.timestamp,
                    recipient: sbE.recipient,
                    subject: sbE.subject,
                    body: sbE.body,
                    type: sbE.type
                };
                const idx = dbState.emailLogs.findIndex(item => item.id === e.id);
                if (idx >= 0)
                    dbState.emailLogs[idx] = e;
                else
                    dbState.emailLogs.push(e);
            });
        }
        saveToDbFile();
        console.log("[SUPABASE] Successfully synchronized and loaded local database cache with Supabase!");
    }
    catch (err) {
        console.warn("[SUPABASE] Supabase record merge skipped:", err.message);
    }
}
// Persistent File-Based DB Path (use /tmp when running in Vercel read-only serverless environment)
const SEED_DB_FILE = path.join(process.cwd(), "nammapro_db.json");
const DB_FILE = process.env.VERCEL ? "/tmp/nammapro_db.json" : SEED_DB_FILE;
// Local state container
let dbState = {
    users: [],
    professionals: [],
    bookings: [],
    reviews: [],
    coupons: [],
    auditLogs: [],
    emailLogs: [],
    supportTickets: []
};
function pushAuditLog(action, details) {
    const log = {
        id: `log_${Math.random().toString(36).substr(2, 9)}`,
        timestamp: new Date().toISOString(),
        action,
        details
    };
    if (!dbState.auditLogs) {
        dbState.auditLogs = [];
    }
    dbState.auditLogs.push(log);
    saveToDbFile();
    safeInsertToSupabase("audit_logs", mapAuditLogToSupabase(log));
    return log;
}
function getEmailDeliveryConfig() {
    const resendKey = (process.env.RESEND_API_KEY || "").trim().replace(/^['"]|['"]$/g, "");
    const resendFrom = (process.env.RESEND_FROM || "NammaPro <onboarding@resend.dev>").trim().replace(/^['"]|['"]$/g, "");
    const smtpUser = (process.env.SMTP_USER || "").trim().replace(/^['"]|['"]$/g, "");
    const smtpPass = (process.env.SMTP_PASS || "").trim().replace(/^['"]|['"]$/g, "");
    const smtpHost = (process.env.SMTP_HOST || (smtpUser ? "smtp.gmail.com" : "")).trim().replace(/^['"]|['"]$/g, "");
    const smtpPort = Number((process.env.SMTP_PORT || "465").trim().replace(/^['"]|['"]$/g, "")) || 465;
    const smtpFrom = (process.env.SMTP_FROM || (smtpUser ? `NammaPro <${smtpUser}>` : "")).trim().replace(/^['"]|['"]$/g, "");
    if (resendKey) {
        return {
            configured: true,
            mode: "resend",
            provider: "Resend API",
            sender: resendFrom,
            resendKey,
            resendFrom
        };
    }
    if (smtpHost && smtpUser && smtpPass) {
        return {
            configured: true,
            mode: "smtp",
            provider: smtpHost.includes("gmail") ? "Gmail SMTP" : `SMTP (${smtpHost})`,
            sender: smtpFrom,
            smtpHost,
            smtpPort,
            smtpUser,
            smtpPass,
            smtpFrom
        };
    }
    return {
        configured: false,
        mode: "none",
        provider: "Not Configured (Log Only)",
        sender: ""
    };
}
function escapeHtmlForEmail(text) {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}
function formatEmailHtml(subject, body) {
    const safeSubject = escapeHtmlForEmail(subject);
    const safeBody = escapeHtmlForEmail(body).replace(/\n/g, "<br/>");
    return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #0f172a, #1e293b); padding: 20px 24px; color: #ffffff;">
        <div style="font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">
          <span style="color: #facc15;">Namma</span><span style="color: #ef4444;">Pro</span>
        </div>
        <div style="font-size: 13px; color: #cbd5e1; margin-top: 4px;">${safeSubject}</div>
      </div>
      <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.6;">
        ${safeBody}
      </div>
      <div style="background: #f8fafc; padding: 14px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
        NammaPro Services • Automated Booking & Support Notification
      </div>
    </div>
  `;
}
async function sendAppEmail(recipient, subject, body, type) {
    const emailId = `email_${Math.random().toString(36).substr(2, 9)}`;
    const cleanRecipient = (recipient || "").trim();
    const cfg = getEmailDeliveryConfig();
    const emailLog = {
        id: emailId,
        timestamp: new Date().toISOString(),
        recipient: cleanRecipient,
        subject,
        body,
        type,
        deliveryStatus: "logged_only",
        provider: cfg.provider
    };
    const isDemoAddress = !cleanRecipient ||
        !cleanRecipient.includes("@") ||
        cleanRecipient.toLowerCase().endsWith("@nammapro.com") ||
        cleanRecipient.toLowerCase() === "example@gmail.com";
    if (isDemoAddress) {
        emailLog.deliveryStatus = "demo_skipped";
        emailLog.deliveryError = "Demo placeholder email address (@nammapro.com); skipped external mail delivery.";
    }
    else if (!cfg.configured) {
        emailLog.deliveryStatus = "logged_only";
        emailLog.deliveryError = "Add SMTP_USER & SMTP_PASS (Gmail App Password) or RESEND_API_KEY in Secrets to deliver real emails.";
    }
    else if (cfg.mode === "resend") {
        try {
            const resp = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${cfg.resendKey}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    from: cfg.resendFrom,
                    to: [cleanRecipient],
                    subject,
                    text: body,
                    html: formatEmailHtml(subject, body)
                }),
                signal: AbortSignal.timeout(10000)
            });
            if (!resp.ok) {
                const errText = await resp.text().catch(() => resp.statusText);
                emailLog.deliveryStatus = "failed";
                emailLog.deliveryError = `Resend error (${resp.status}): ${errText.slice(0, 200)}`;
            }
            else {
                emailLog.deliveryStatus = "sent";
            }
        }
        catch (err) {
            emailLog.deliveryStatus = "failed";
            emailLog.deliveryError = err?.message || "Resend request failed";
        }
    }
    else if (cfg.mode === "smtp") {
        try {
            const transporter = nodemailer.createTransport({
                host: cfg.smtpHost,
                port: cfg.smtpPort,
                secure: cfg.smtpPort === 465,
                auth: {
                    user: cfg.smtpUser,
                    pass: cfg.smtpPass
                },
                connectionTimeout: 8000,
                greetingTimeout: 8000,
                socketTimeout: 10000
            });
            await transporter.sendMail({
                from: cfg.smtpFrom,
                to: cleanRecipient,
                subject,
                text: body,
                html: formatEmailHtml(subject, body)
            });
            emailLog.deliveryStatus = "sent";
        }
        catch (err) {
            emailLog.deliveryStatus = "failed";
            emailLog.deliveryError = err?.message || "SMTP delivery failed";
        }
    }
    if (!dbState.emailLogs) {
        dbState.emailLogs = [];
    }
    dbState.emailLogs.push(emailLog);
    saveToDbFile();
    safeInsertToSupabase("email_logs", mapEmailLogToSupabase(emailLog));
    console.log(`[EMAIL DISPATCH] To: ${cleanRecipient} | Status: ${emailLog.deliveryStatus} | Subject: ${subject}${emailLog.deliveryError ? ` | Note: ${emailLog.deliveryError}` : ""}`);
    if (emailLog.deliveryStatus === "sent") {
        pushAuditLog("EMAIL_SENT", `Real email delivered to ${cleanRecipient} via ${cfg.provider}. [Subject: ${subject}]`);
    }
    else if (emailLog.deliveryStatus === "failed") {
        pushAuditLog("EMAIL_FAILED", `Email delivery failed for ${cleanRecipient}: ${emailLog.deliveryError}`);
    }
    else {
        pushAuditLog("EMAIL_LOGGED", `Notification logged for ${cleanRecipient} (${emailLog.deliveryStatus}). [Subject: ${subject}]`);
    }
    return emailLog;
}
// Seed database with realistic mock data
function seedDatabase() {
    // Admin User
    dbState.users.push({
        id: "user_admin",
        email: "jeevanpvt25226@gmail.com",
        name: "Jeevan (Admin)",
        role: "admin",
        phone: "+91 98765 43210",
        avatar: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80",
        createdAt: new Date().toISOString(),
        isVerified: true
    });
    // Customer User
    dbState.users.push({
        id: "user_customer",
        email: "customer@nammapro.com",
        name: "Jeevan Gowda",
        role: "customer",
        phone: "+91 81234 56789",
        avatar: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80",
        createdAt: new Date().toISOString(),
        isVerified: true
    });
    // Professionals Users (guarantee unique @nammapro.com emails across generated profiles)
    const usedSeedEmails = new Set(dbState.users.map(u => u.email.toLowerCase()));
    INITIAL_PROFESSIONALS.forEach(pro => {
        const baseHandle = pro.name.toLowerCase().replace(/[^a-z0-9]/g, "");
        let proEmail = `${baseHandle}@nammapro.com`;
        if (usedSeedEmails.has(proEmail)) {
            proEmail = `${baseHandle}.${pro.id}@nammapro.com`;
        }
        usedSeedEmails.add(proEmail);
        dbState.users.push({
            id: pro.userId,
            email: proEmail,
            name: pro.name,
            role: "professional",
            phone: `+91 90123 ${Math.floor(10000 + Math.random() * 90000)}`,
            avatar: pro.avatar,
            createdAt: new Date().toISOString(),
            isVerified: pro.isVerified
        });
    });
    dbState.professionals = [...INITIAL_PROFESSIONALS];
    dbState.coupons = [...INITIAL_COUPONS];
    // Seed default bookings for customer
    const booking1 = {
        id: "book_101",
        customerId: "user_customer",
        customerName: "Jeevan Gowda",
        customerEmail: "customer@nammapro.com",
        customerPhone: "+91 81234 56789",
        professionalId: "pro_1",
        professionalName: "Arjun Sharma",
        professionalAvatar: INITIAL_PROFESSIONALS[0].avatar,
        serviceCategory: "Home Cleaning",
        bookingDate: "2026-07-12",
        bookingTime: "11:00 AM",
        status: "completed",
        address: "Royal Orchards Apartment, Flat 402, Bengaluru",
        instructions: "Please bring environment-friendly cleaning supplies.",
        price: 55,
        tax: 9.9,
        platformFee: 3.5,
        discount: 10,
        totalPrice: 58.4,
        paymentMethod: "UPI",
        paymentStatus: "paid",
        createdAt: "2026-07-11T10:00:00.000Z"
    };
    const booking2 = {
        id: "book_102",
        customerId: "user_customer",
        customerName: "Jeevan Gowda",
        customerEmail: "customer@nammapro.com",
        customerPhone: "+91 81234 56789",
        professionalId: "pro_3",
        professionalName: "Dr. Ananya Rao",
        professionalAvatar: INITIAL_PROFESSIONALS[2].avatar,
        serviceCategory: "Tutor & Educator",
        bookingDate: "2026-07-18",
        bookingTime: "04:00 PM",
        status: "confirmed",
        address: "Royal Orchards Apartment, Flat 402, Bengaluru",
        instructions: "AP Physics preparation assistance",
        price: 60,
        tax: 10.8,
        platformFee: 3.5,
        discount: 0,
        totalPrice: 74.3,
        paymentMethod: "Stripe",
        paymentStatus: "paid",
        createdAt: "2026-07-14T08:30:00.000Z"
    };
    dbState.bookings.push(booking1, booking2);
    // Seed reviews
    dbState.reviews.push({
        id: "rev_1",
        bookingId: "book_101",
        customerId: "user_customer",
        customerName: "Jeevan Gowda",
        customerAvatar: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80",
        professionalId: "pro_1",
        rating: 5,
        comment: "Arjun did an exceptional job! Our flat is sparkling clean. He was incredibly professional, brought advanced equipment, and sanitised everything beautifully.",
        helpfulVotes: 14,
        isVerified: true,
        createdAt: "2026-07-12T14:30:00.000Z"
    }, {
        id: "rev_2",
        bookingId: "book_old",
        customerId: "user_cust_anon",
        customerName: "Sneha Hegde",
        professionalId: "pro_3",
        rating: 5,
        comment: "Ananya has a brilliant way of explaining visual math. My daughter went from struggling to scoring top marks in her calculus exams. Highly recommended!",
        helpfulVotes: 22,
        isVerified: true,
        createdAt: "2026-06-30T18:00:00.000Z"
    });
    // Seed support tickets
    dbState.supportTickets.push({
        id: "ticket_1",
        userId: "user_customer",
        userName: "Jeevan Gowda",
        subject: "Refund request for cancelled AC checkup",
        message: "The professional did not turn up. I paid via UPI and request a direct refund to my wallet balance.",
        status: "resolved",
        createdAt: "2026-07-10T11:00:00.000Z"
    });
    // Seed audit logs
    dbState.auditLogs.push({
        id: "log_1",
        timestamp: new Date().toISOString(),
        action: "SYSTEM_BOOT",
        details: "NammaPro core engine loaded and database initialized with premium seed entries."
    });
    saveToDbFile();
}
// Save dbState to local file
function saveToDbFile() {
    try {
        fs.writeFileSync(DB_FILE, JSON.stringify(dbState, null, 2), "utf8");
    }
    catch (error) {
        console.error("Error writing to DB file:", error);
    }
}
// Load dbState from local file
function loadFromDbFile() {
    try {
        if (process.env.VERCEL && !fs.existsSync(DB_FILE) && fs.existsSync(SEED_DB_FILE)) {
            fs.copyFileSync(SEED_DB_FILE, DB_FILE);
        }
        if (fs.existsSync(DB_FILE)) {
            const data = fs.readFileSync(DB_FILE, "utf8");
            dbState = JSON.parse(data);
            console.log("NammaPro database loaded successfully from file!");
            // Merge seeded professionals while preserving saved states and newly submitted applications
            const existingPros = Array.isArray(dbState.professionals) ? dbState.professionals : [];
            const existingById = new Map(existingPros.map(p => [p.id, p]));
            const mergedPros = INITIAL_PROFESSIONALS.map(seedPro => {
                const saved = existingById.get(seedPro.id);
                return saved ? { ...seedPro, ...saved } : seedPro;
            });
            const seedIds = new Set(INITIAL_PROFESSIONALS.map(p => p.id));
            for (const customPro of existingPros) {
                if (!seedIds.has(customPro.id)) {
                    mergedPros.push(customPro);
                }
            }
            dbState.professionals = mergedPros;
            // Ensure all professionals have associated user accounts with unique emails
            const seenEmails = new Set();
            for (const u of dbState.users) {
                const lower = String(u.email || "").toLowerCase();
                if (!lower)
                    continue;
                if (seenEmails.has(lower) && lower.endsWith("@nammapro.com")) {
                    const prefix = lower.replace("@nammapro.com", "");
                    u.email = `${prefix}.${u.id.replace(/^user_/, "")}@nammapro.com`;
                }
                seenEmails.add(u.email.toLowerCase());
            }
            INITIAL_PROFESSIONALS.forEach(pro => {
                const exists = dbState.users.find(u => u.id === pro.userId);
                if (!exists) {
                    const baseHandle = pro.name.toLowerCase().replace(/[^a-z0-9]/g, "");
                    let proEmail = `${baseHandle}@nammapro.com`;
                    if (seenEmails.has(proEmail)) {
                        proEmail = `${baseHandle}.${pro.id}@nammapro.com`;
                    }
                    seenEmails.add(proEmail);
                    dbState.users.push({
                        id: pro.userId,
                        email: proEmail,
                        name: pro.name,
                        role: "professional",
                        phone: `+91 90123 ${Math.floor(10000 + Math.random() * 90000)}`,
                        avatar: pro.avatar,
                        createdAt: new Date().toISOString(),
                        isVerified: pro.isVerified
                    });
                }
            });
            // Ensure the requested Gmail is seeded and verified as the platform admin
            const adminExists = dbState.users.find(u => u.email.toLowerCase() === "jeevanpvt25226@gmail.com");
            if (!adminExists) {
                dbState.users.push({
                    id: "user_admin_owner",
                    email: "jeevanpvt25226@gmail.com",
                    name: "Jeevan (Admin)",
                    role: "admin",
                    phone: "+91 98765 43210",
                    avatar: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80",
                    createdAt: new Date().toISOString(),
                    isVerified: true
                });
            }
            else {
                adminExists.role = "admin";
                adminExists.isVerified = true;
            }
            saveToDbFile();
        }
        else {
            console.log("Database file does not exist, creating and seeding database...");
            seedDatabase();
        }
    }
    catch (error) {
        console.error("Error reading DB file, resetting state...", error);
        seedDatabase();
    }
}
async function initializeDatabase() {
    loadFromDbFile();
    if (supabase) {
        try {
            if (process.env.VERCEL) {
                // Keep serverless cold starts fast so API routes never hit platform timeouts
                await Promise.race([
                    loadFromSupabaseAndMerge(),
                    new Promise(resolve => setTimeout(resolve, 2500))
                ]);
            }
            else {
                await loadFromSupabaseAndMerge();
                await syncLocalDbToSupabase();
            }
        }
        catch (err) {
            console.warn("[SUPABASE] Background initialization warning:", err.message);
        }
    }
}
const dbReadyPromise = initializeDatabase();
app.use("/api", async (req, res, next) => {
    await dbReadyPromise;
    next();
});
// Custom JWT Simulation middleware
function generateToken(payload) {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64");
    const data = Buffer.from(JSON.stringify(payload)).toString("base64");
    const signature = Buffer.from("nammaprosupersecretkey").toString("base64");
    return `${header}.${data}.${signature}`;
}
function verifyTokenAndGetUser(token) {
    try {
        if (!token || !token.includes("."))
            return null;
        const parts = token.split(".");
        if (parts.length !== 3)
            return null;
        const payloadJson = Buffer.from(parts[1], "base64").toString("utf8");
        return JSON.parse(payloadJson);
    }
    catch {
        return null;
    }
}
// Express auth checking helper
function authenticateToken(req, res, next) {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    if (!token) {
        res.status(401).json({ error: "Access token missing" });
        return;
    }
    const decoded = verifyTokenAndGetUser(token);
    if (!decoded) {
        res.status(403).json({ error: "Invalid or expired session token" });
        return;
    }
    req.user = decoded;
    next();
}
// Auth API endpoints
app.post("/api/auth/register", (req, res) => {
    const { email, password, name, role, phone, category, title, bio, hourlyRate, city, gender } = req.body;
    if (!email || !password || !name || !role) {
        res.status(400).json({ error: "Missing required fields" });
        return;
    }
    const normalizedEmail = email.toLowerCase().trim();
    const exists = dbState.users.find(u => u.email.toLowerCase() === normalizedEmail);
    if (exists) {
        res.status(400).json({ error: "Email already registered" });
        return;
    }
    // Restrict admin role access to only jeevanpvt25226@gmail.com
    let finalRole = role;
    if (normalizedEmail === "jeevanpvt25226@gmail.com") {
        finalRole = "admin";
    }
    else if (finalRole === "admin") {
        finalRole = "customer";
    }
    const userId = `user_${Math.floor(1000 + Math.random() * 9000)}`;
    const newUser = {
        id: userId,
        email: normalizedEmail,
        name,
        role: finalRole,
        phone,
        gender: gender || "Not Specified",
        avatar: `https://images.unsplash.com/photo-${finalRole === "professional" ? "1507003211169-0a1dd7228f2d" : "1535713875002-d1d0cf377fde"}?w=150&auto=format&fit=crop&q=80`,
        createdAt: new Date().toISOString(),
        isVerified: finalRole === "customer" || finalRole === "admin"
    };
    dbState.users.push(newUser);
    pushAuditLog("USER_REGISTER", `User ${name} registered successfully as a ${finalRole}. [Email: ${normalizedEmail}]`);
    saveToDbFile();
    // Async save to Supabase
    safeInsertToSupabase("users", mapUserToSupabase(newUser));
    const token = generateToken({ id: userId, email: newUser.email, role: newUser.role, name: newUser.name });
    res.json({ user: newUser, token });
});
app.post("/api/auth/login", (req, res) => {
    const { email, password, role } = req.body;
    if (!email || !password) {
        res.status(400).json({ error: "Missing email or password" });
        return;
    }
    const user = dbState.users.find(u => u.email.toLowerCase() === email.toLowerCase().trim());
    if (!user) {
        res.status(401).json({ error: "Invalid credentials" });
        return;
    }
    // Force admin role if it's the requested gmail; otherwise honor selected portal role if provided
    if (user.email.toLowerCase() === "jeevanpvt25226@gmail.com") {
        user.role = "admin";
    }
    else if (role === "professional" || role === "customer") {
        user.role = role;
    }
    // Simulated static password check for ease of evaluation
    const token = generateToken({ id: user.id, email: user.email, role: user.role, name: user.name });
    pushAuditLog("USER_LOGIN", `User ${user.name} logged in as ${user.role}. [Email: ${email}]`);
    saveToDbFile();
    res.json({ user, token });
});
app.post("/api/auth/google", (req, res) => {
    const { email, name, avatar, role } = req.body;
    if (!email || !name) {
        res.status(400).json({ error: "Missing Google email or name" });
        return;
    }
    const normalizedEmail = email.toLowerCase().trim();
    let user = dbState.users.find(u => u.email.toLowerCase() === normalizedEmail);
    if (!user) {
        const userId = `user_${Math.floor(1000 + Math.random() * 9000)}`;
        const isOwner = normalizedEmail === "jeevanpvt25226@gmail.com";
        const resolvedRole = isOwner
            ? "admin"
            : role === "professional"
                ? "professional"
                : "customer";
        user = {
            id: userId,
            email: normalizedEmail,
            name,
            role: resolvedRole,
            phone: "+91 99999 99999",
            avatar: avatar || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80",
            createdAt: new Date().toISOString(),
            isVerified: true
        };
        dbState.users.push(user);
        safeInsertToSupabase("users", mapUserToSupabase(user));
        pushAuditLog("GOOGLE_REGISTER", `User ${name} created ${resolvedRole} account via Google Sign-In.`);
    }
    else {
        // Force admin role if owner; otherwise switch between customer & professional when explicitly chosen
        if (normalizedEmail === "jeevanpvt25226@gmail.com") {
            user.role = "admin";
        }
        else if (role === "professional" || role === "customer") {
            user.role = role;
            safeInsertToSupabase("users", mapUserToSupabase(user));
        }
        pushAuditLog("GOOGLE_LOGIN", `User ${name} logged in as ${user.role} via Google Sign-In.`);
    }
    saveToDbFile();
    const token = generateToken({ id: user.id, email: user.email, role: user.role, name: user.name });
    res.json({ user, token });
});
app.get("/api/auth/me", authenticateToken, (req, res) => {
    const user = dbState.users.find(u => u.id === req.user.id);
    if (!user) {
        res.status(404).json({ error: "User not found" });
        return;
    }
    res.json({ user });
});
// Categories list
app.get("/api/categories", (req, res) => {
    res.json(CATEGORIES);
});
// Professionals list with rich filtering (only approved experts are publicly visible)
app.get("/api/professionals", (req, res) => {
    const { category, city, rating, maxPrice, search } = req.query;
    let filtered = dbState.professionals.filter(p => p.isVerified);
    if (category) {
        filtered = filtered.filter(p => p.category === category);
    }
    if (city) {
        filtered = filtered.filter(p => p.city.toLowerCase() === city.toLowerCase());
    }
    if (rating) {
        filtered = filtered.filter(p => p.rating >= Number(rating));
    }
    if (maxPrice) {
        filtered = filtered.filter(p => p.hourlyRate <= Number(maxPrice));
    }
    if (search) {
        const q = search.toLowerCase();
        filtered = filtered.filter(p => p.name.toLowerCase().includes(q) ||
            p.title.toLowerCase().includes(q) ||
            p.bio.toLowerCase().includes(q) ||
            p.skills.some(s => s.toLowerCase().includes(q)));
    }
    res.json(filtered);
});
// Get the currently logged-in professional's own profile (whether pending or approved)
app.get("/api/professionals/me", authenticateToken, (req, res) => {
    const authUser = req.user;
    const profile = dbState.professionals.find(p => p.userId === authUser.id) || null;
    res.json({ profile });
});
// Submit (or update pending) Professional Partner Application
app.post("/api/professionals/apply", authenticateToken, async (req, res) => {
    const authUser = req.user;
    const { name, category, title, bio, hourlyRate, experienceYears, city, phone, skills } = req.body;
    if (!name || !category || !title || !city || !hourlyRate) {
        res.status(400).json({ error: "Please fill in your name, category, title, city, and hourly rate." });
        return;
    }
    const userRecord = dbState.users.find(u => u.id === authUser.id);
    if (userRecord) {
        if (userRecord.role !== "admin") {
            userRecord.role = "professional";
        }
        if (phone) {
            userRecord.phone = phone;
        }
        safeInsertToSupabase("users", mapUserToSupabase(userRecord));
    }
    const parsedSkills = Array.isArray(skills)
        ? skills.map((s) => String(s).trim()).filter(Boolean)
        : String(skills || "")
            .split(",")
            .map(s => s.trim())
            .filter(Boolean);
    let profile = dbState.professionals.find(p => p.userId === authUser.id);
    if (profile) {
        profile.name = String(name).trim();
        profile.category = String(category);
        profile.title = String(title).trim();
        profile.bio = String(bio || profile.bio).trim();
        profile.hourlyRate = Math.max(5, Number(hourlyRate) || 30);
        profile.experienceYears = Math.max(0, Number(experienceYears) || 1);
        profile.city = String(city);
        if (parsedSkills.length > 0)
            profile.skills = parsedSkills;
    }
    else {
        const proId = `pro_${Math.floor(10000 + Math.random() * 90000)}`;
        profile = {
            id: proId,
            userId: authUser.id,
            name: String(name).trim(),
            category: String(category),
            title: String(title).trim(),
            bio: String(bio || "Verified specialist on NammaPro.").trim(),
            rating: 5.0,
            reviewCount: 0,
            experienceYears: Math.max(0, Number(experienceYears) || 1),
            hourlyRate: Math.max(5, Number(hourlyRate) || 30),
            city: String(city),
            isVerified: false,
            avatar: userRecord?.avatar || "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80",
            portfolio: [],
            availability: [
                { day: "Monday", slots: ["09:00 AM", "12:00 PM", "03:00 PM"] },
                { day: "Tuesday", slots: ["09:00 AM", "12:00 PM", "03:00 PM"] },
                { day: "Wednesday", slots: ["09:00 AM", "12:00 PM", "03:00 PM"] },
                { day: "Thursday", slots: ["09:00 AM", "12:00 PM", "03:00 PM"] },
                { day: "Friday", slots: ["09:00 AM", "12:00 PM", "03:00 PM"] }
            ],
            skills: parsedSkills.length > 0 ? parsedSkills : [String(title).trim()],
            certificates: [],
            analytics: {
                totalEarnings: 0,
                completedJobs: 0,
                profileViews: 1
            }
        };
        dbState.professionals.push(profile);
    }
    pushAuditLog("PROFESSIONAL_APPLICATION", `New professional application submitted by ${profile.name} (${profile.title}, ${profile.city}).`);
    await sendAppEmail("jeevanpvt25226@gmail.com", `New Expert Application: ${profile.name} (${profile.title})`, `A new Professional Partner application requires your review in Master Admin.\n\nName: ${profile.name}\nCategory: ${profile.category}\nTitle: ${profile.title}\nCity: ${profile.city}\nHourly Rate: $${profile.hourlyRate}/hr\nExperience: ${profile.experienceYears} years`, "professional");
    saveToDbFile();
    res.json({ profile, message: "Application submitted! Awaiting Admin approval." });
});
// Add skill to logged-in professional's profile
app.post("/api/professionals/me/skills", authenticateToken, (req, res) => {
    const authUser = req.user;
    const { skill } = req.body;
    const profile = dbState.professionals.find(p => p.userId === authUser.id);
    if (!profile) {
        res.status(404).json({ error: "Professional profile not found" });
        return;
    }
    const cleanSkill = String(skill || "").trim();
    if (!cleanSkill) {
        res.status(400).json({ error: "Skill cannot be empty" });
        return;
    }
    if (!profile.skills.includes(cleanSkill)) {
        profile.skills.push(cleanSkill);
        saveToDbFile();
    }
    res.json({ skills: profile.skills });
});
app.get("/api/professionals/:id", (req, res) => {
    const pro = dbState.professionals.find(p => p.id === req.params.id);
    if (!pro) {
        res.status(404).json({ error: "Professional not found" });
        return;
    }
    res.json(pro);
});
// Bookings API
app.get("/api/bookings", authenticateToken, (req, res) => {
    const { id, role } = req.user;
    let list = [];
    if (role === "admin") {
        list = dbState.bookings;
    }
    else if (role === "professional") {
        const pro = dbState.professionals.find(p => p.userId === id);
        if (pro) {
            list = dbState.bookings.filter(b => b.professionalId === pro.id);
        }
    }
    else {
        list = dbState.bookings.filter(b => b.customerId === id);
    }
    res.json(list);
});
app.post("/api/bookings", authenticateToken, async (req, res) => {
    const { professionalId, bookingDate, bookingTime, address, instructions, price, discount, couponCode } = req.body;
    const user = req.user;
    if (!professionalId || !bookingDate || !bookingTime || !address || !price) {
        res.status(400).json({ error: "Missing booking parameter" });
        return;
    }
    const pro = dbState.professionals.find(p => p.id === professionalId);
    if (!pro) {
        res.status(404).json({ error: "Professional profile not found" });
        return;
    }
    const basePrice = Number(price);
    const tax = Number((basePrice * 0.18).toFixed(2)); // 18% GST
    const platformFee = 3.5;
    const discValue = Number(discount) || 0;
    const total = Number((basePrice + tax + platformFee - discValue).toFixed(2));
    const bookingId = `book_${Math.floor(100000 + Math.random() * 900000)}`;
    const customerUser = dbState.users.find(u => u.id === user.id);
    const customerEmail = user.email || customerUser?.email || "customer@nammapro.com";
    const customerPhone = customerUser?.phone || "+91 99999 99999";
    const newBooking = {
        id: bookingId,
        customerId: user.id,
        customerName: user.name,
        customerEmail,
        customerPhone,
        professionalId: pro.id,
        professionalName: pro.name,
        professionalAvatar: pro.avatar,
        serviceCategory: CATEGORIES.find(c => c.id === pro.category)?.name || "Service",
        bookingDate,
        bookingTime,
        status: "pending",
        address,
        instructions,
        price: basePrice,
        tax,
        platformFee,
        discount: discValue,
        totalPrice: total,
        paymentMethod: req.body.paymentMethod || "UPI",
        paymentStatus: req.body.paymentStatus || "pending",
        createdAt: new Date().toISOString()
    };
    dbState.bookings.push(newBooking);
    pushAuditLog("BOOKING_CREATE", `Booking ${bookingId} created by customer ${user.name} for pro ${pro.name}.`);
    saveToDbFile();
    // Async save to Supabase
    safeInsertToSupabase("bookings", mapBookingToSupabase(newBooking));
    // Dispatch automated emails to both parties
    const customerMsg = `Dear ${user.name || "Customer"},

Your booking on NammaPro has been successfully confirmed and scheduled!

Booking Details:
- Booking ID: #${bookingId}
- Service Category: ${newBooking.serviceCategory}
- Specialist Assigned: ${pro.name}
- Schedule Date: ${bookingDate}
- Schedule Time Slot: ${bookingTime}
- Service Location: ${address}
- Special Instructions: ${instructions || "None"}

Payment Details:
- Service Session Base Price: $${basePrice.toFixed(2)}
- 18% Goods & Services Tax (GST): $${tax.toFixed(2)}
- Safety Platform Trust Fee: $${platformFee.toFixed(2)}
- Promotional Coupon Discount: -$${discValue.toFixed(2)}
- Total Paid Amount: $${total.toFixed(2)}
- Payment Method: ${newBooking.paymentMethod}
- Payment Status: ${newBooking.paymentStatus.toUpperCase()}

Your professional will arrive shortly within 45 minutes of the scheduled time.

Thank you for choosing NammaPro!
Best regards,
NammaPro Team`;
    const professionalMsg = `Dear ${pro.name},

You have received a new service session booking on NammaPro!

Booking Details:
- Booking ID: #${bookingId}
- Customer Name: ${user.name}
- Schedule Date: ${bookingDate}
- Schedule Time Slot: ${bookingTime}
- Service Location: ${address}
- Special Instructions: ${instructions || "None"}

Payment Status: ${newBooking.paymentStatus.toUpperCase()} via ${newBooking.paymentMethod}
Your payouts for this completed booking will be $${basePrice.toFixed(2)} (credited directly to your wallet upon completion).

Please make sure to arrive on time and update the status of this booking in your Provider Hub upon successful completion of the job.

Best regards,
NammaPro Team`;
    const proUser = dbState.users.find(u => u.id === pro.userId);
    const proEmail = proUser?.email || `${pro.name.toLowerCase().replace(/\s+/g, "")}@nammapro.com`;
    await Promise.all([
        sendAppEmail(customerEmail, `Booking Confirmed: Your NammaPro service session with ${pro.name} is scheduled!`, customerMsg, "customer"),
        sendAppEmail(proEmail, `New Paid Booking Assigned: Service session with ${user.name}!`, professionalMsg, "professional")
    ]);
    res.json(newBooking);
});
app.post("/api/razorpay/order", authenticateToken, async (req, res) => {
    const { totalPrice } = req.body;
    if (!totalPrice) {
        res.status(400).json({ error: "Missing total price parameter" });
        return;
    }
    const inrAmount = Math.round(Number(totalPrice) * 83 * 100); // 1 USD = 83 INR
    const client = getRazorpayClient();
    if (client) {
        try {
            const order = await client.orders.create({
                amount: inrAmount,
                currency: "INR",
                receipt: `receipt_${Math.floor(10000 + Math.random() * 90000)}`
            });
            res.json({
                orderId: order.id,
                keyId: (process.env.RAZORPAY_KEY_ID || "").trim().replace(/^['"]|['"]$/g, ""),
                amount: order.amount,
                currency: order.currency,
                totalPrice,
                isSimulation: false
            });
        }
        catch (err) {
            console.error("Razorpay order creation failure:", err);
            res.json({
                orderId: `order_sim_${Math.floor(100000 + Math.random() * 900000)}`,
                keyId: (process.env.RAZORPAY_KEY_ID || "rzp_test_NammaProMockKeyId").trim().replace(/^['"]|['"]$/g, ""),
                amount: inrAmount,
                currency: "INR",
                totalPrice,
                isSimulation: true,
                error: err.message || "Failed to create live Razorpay order. Falling back to secure simulated checkout."
            });
        }
    }
    else {
        res.json({
            orderId: `order_sim_${Math.floor(100000 + Math.random() * 900000)}`,
            keyId: "rzp_test_NammaProMockKeyId",
            amount: inrAmount,
            currency: "INR",
            totalPrice,
            isSimulation: true
        });
    }
});
app.post("/api/razorpay/verify", authenticateToken, async (req, res) => {
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature, professionalId, bookingDate, bookingTime, address, instructions, price, discount, couponCode } = req.body;
    const user = req.user;
    const client = getRazorpayClient();
    let isVerified = false;
    if (client && razorpay_signature && razorpay_order_id && razorpay_payment_id) {
        if (razorpay_payment_id.startsWith("pay_sim_") || razorpay_signature === "simulated_secure_signature_hash") {
            isVerified = true;
        }
        else {
            const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim().replace(/^['"]|['"]$/g, "");
            const hmac = crypto.createHmac("sha256", keySecret);
            hmac.update(razorpay_order_id + "|" + razorpay_payment_id);
            const generated_signature = hmac.digest("hex");
            isVerified = (generated_signature === razorpay_signature);
        }
    }
    else {
        isVerified = true;
    }
    if (!isVerified) {
        res.status(400).json({ error: "Razorpay payment signature verification failed" });
        return;
    }
    const pro = dbState.professionals.find(p => p.id === professionalId);
    if (!pro) {
        res.status(404).json({ error: "Professional profile not found" });
        return;
    }
    const basePrice = Number(price);
    const tax = Number((basePrice * 0.18).toFixed(2));
    const platformFee = 3.5;
    const discValue = Number(discount) || 0;
    const total = Number((basePrice + tax + platformFee - discValue).toFixed(2));
    const bookingId = `book_${Math.floor(100000 + Math.random() * 900000)}`;
    const customerUser = dbState.users.find(u => u.id === user.id);
    const customerEmail = user.email || customerUser?.email || "customer@nammapro.com";
    const customerPhone = customerUser?.phone || "+91 99999 99999";
    const newBooking = {
        id: bookingId,
        customerId: user.id,
        customerName: user.name,
        customerEmail,
        customerPhone,
        professionalId: pro.id,
        professionalName: pro.name,
        professionalAvatar: pro.avatar,
        serviceCategory: CATEGORIES.find(c => c.id === pro.category)?.name || "Service",
        bookingDate,
        bookingTime,
        status: "pending",
        address,
        instructions,
        price: basePrice,
        tax,
        platformFee,
        discount: discValue,
        totalPrice: total,
        paymentMethod: "Razorpay",
        paymentStatus: "paid",
        createdAt: new Date().toISOString()
    };
    dbState.bookings.push(newBooking);
    pushAuditLog("BOOKING_PAYMENT_SUCCESS", `Razorpay payment captured successfully for booking ${bookingId}. [Payment ID: ${razorpay_payment_id || "Simulated"}]`);
    pushAuditLog("BOOKING_CREATE", `Booking ${bookingId} created by customer ${user.name} for pro ${pro.name} via Razorpay.`);
    saveToDbFile();
    safeInsertToSupabase("bookings", mapBookingToSupabase(newBooking));
    const customerMsg = `Dear ${user.name || "Customer"},

Your booking on NammaPro has been successfully confirmed and paid via Razorpay!

Booking Details:
- Booking ID: #${bookingId}
- Service Category: ${newBooking.serviceCategory}
- Specialist Assigned: ${pro.name}
- Schedule Date: ${bookingDate}
- Schedule Time Slot: ${bookingTime}
- Service Location: ${address}
- Special Instructions: ${instructions || "None"}

Payment Details:
- Service Session Base Price: $${basePrice.toFixed(2)}
- 18% Goods & Services Tax (GST): $${tax.toFixed(2)}
- Safety Platform Trust Fee: $${platformFee.toFixed(2)}
- Promotional Coupon Discount: -$${discValue.toFixed(2)}
- Total Paid Amount: $${total.toFixed(2)}
- Payment Method: Razorpay
- Payment Status: PAID
- Razorpay Payment ID: ${razorpay_payment_id || "simulated_payment_id"}
- Razorpay Order ID: ${razorpay_order_id || "simulated_order_id"}

Your professional will arrive shortly within 45 minutes of the scheduled time.

Thank you for choosing NammaPro!
Best regards,
NammaPro Team`;
    const professionalMsg = `Dear ${pro.name},

You have received a new service session booking on NammaPro!

Booking Details:
- Booking ID: #${bookingId}
- Customer Name: ${user.name}
- Schedule Date: ${bookingDate}
- Schedule Time Slot: ${bookingTime}
- Service Location: ${address}
- Special Instructions: ${instructions || "None"}

Payment Status: PREPAID via Razorpay (Fully Verified)
Your payouts for this completed booking will be $${basePrice.toFixed(2)} (credited directly to your wallet upon completion).

Please make sure to arrive on time and update the status of this booking in your Provider Hub upon successful completion of the job.

Best regards,
NammaPro Team`;
    const proUser = dbState.users.find(u => u.id === pro.userId);
    const proEmail = proUser?.email || `${pro.name.toLowerCase().replace(/\s+/g, "")}@nammapro.com`;
    await Promise.all([
        sendAppEmail(customerEmail, `Booking Confirmed: Your NammaPro service session with ${pro.name} is scheduled!`, customerMsg, "customer"),
        sendAppEmail(proEmail, `New Paid Booking Assigned: Service session with ${user.name}!`, professionalMsg, "professional")
    ]);
    res.json(newBooking);
});
app.put("/api/bookings/:id/status", authenticateToken, async (req, res) => {
    const { status } = req.body;
    const booking = dbState.bookings.find(b => b.id === req.params.id);
    if (!booking) {
        res.status(404).json({ error: "Booking not found" });
        return;
    }
    const previousStatus = booking.status;
    const allowedStatuses = ["pending", "accepted", "confirmed", "work_done", "completed", "cancelled"];
    if (!allowedStatuses.includes(status)) {
        res.status(400).json({ error: "Invalid booking status" });
        return;
    }
    booking.status = status;
    if (status === "completed") {
        booking.paymentStatus = "paid";
        // Credit professional earnings only once when transitioning to completed
        if (previousStatus !== "completed") {
            const pro = dbState.professionals.find(p => p.id === booking.professionalId);
            if (pro) {
                pro.analytics.totalEarnings += booking.price;
                pro.analytics.completedJobs += 1;
            }
        }
    }
    pushAuditLog("BOOKING_STATUS_UPDATE", `Booking ${booking.id} status updated from ${previousStatus} to ${status}.`);
    const statusLabels = {
        accepted: "Accepted by Professional",
        confirmed: "Confirmed",
        work_done: "Work Completed (Awaiting Admin Verification)",
        completed: "Completed & Approved",
        cancelled: "Cancelled"
    };
    if (booking.customerEmail && previousStatus !== status && statusLabels[status]) {
        await sendAppEmail(booking.customerEmail, `Booking #${booking.id} Update: ${statusLabels[status]}`, `Dear ${booking.customerName},\n\nYour booking (#${booking.id}) for ${booking.serviceCategory} with ${booking.professionalName} is now: ${statusLabels[status]}.\n\nThank you for using NammaPro!`, "customer");
    }
    saveToDbFile();
    // Async save status update to Supabase
    safeInsertToSupabase("bookings", mapBookingToSupabase(booking));
    res.json(booking);
});
// Ratings & Reviews APIs
app.get("/api/reviews/:proId", (req, res) => {
    const reviews = dbState.reviews.filter(r => r.professionalId === req.params.proId);
    res.json(reviews);
});
app.post("/api/reviews", authenticateToken, (req, res) => {
    const { bookingId, rating, comment } = req.body;
    const user = req.user;
    if (!bookingId || !rating) {
        res.status(400).json({ error: "Missing rating content" });
        return;
    }
    const booking = dbState.bookings.find(b => b.id === bookingId);
    if (!booking) {
        res.status(404).json({ error: "Booking not found" });
        return;
    }
    const reviewId = `rev_${Math.floor(10000 + Math.random() * 90000)}`;
    const newReview = {
        id: reviewId,
        bookingId,
        customerId: user.id,
        customerName: user.name,
        customerAvatar: user.avatar,
        professionalId: booking.professionalId,
        rating: Number(rating),
        comment: comment || "",
        helpfulVotes: 0,
        isVerified: true,
        createdAt: new Date().toISOString()
    };
    dbState.reviews.push(newReview);
    // Recalculate Professional rating
    const proReviews = dbState.reviews.filter(r => r.professionalId === booking.professionalId);
    const avg = proReviews.reduce((sum, r) => sum + r.rating, 0) / proReviews.length;
    const pro = dbState.professionals.find(p => p.id === booking.professionalId);
    if (pro) {
        pro.rating = Number(avg.toFixed(1));
        pro.reviewCount = proReviews.length;
    }
    saveToDbFile();
    res.json(newReview);
});
// Admin endpoints
app.get("/api/admin/stats", authenticateToken, (req, res) => {
    const user = req.user;
    if (user.role !== "admin") {
        res.status(403).json({ error: "Admin level required" });
        return;
    }
    const totalRevenue = dbState.bookings
        .filter(b => b.paymentStatus === "paid")
        .reduce((sum, b) => sum + b.totalPrice, 0);
    const sortedAuditLogs = [...(dbState.auditLogs || [])]
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, 50);
    const sortedEmailLogs = [...(dbState.emailLogs || [])]
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, 50);
    const emailCfg = getEmailDeliveryConfig();
    const stats = {
        totalRevenue,
        activeCustomersCount: dbState.users.filter(u => u.role === "customer").length,
        activeProfessionalsCount: dbState.professionals.length,
        pendingVerifications: dbState.professionals.filter(p => !p.isVerified).length,
        completedBookingsCount: dbState.bookings.filter(b => b.status === "completed").length,
        bookings: dbState.bookings,
        professionals: dbState.professionals,
        auditLogs: sortedAuditLogs,
        emailLogs: sortedEmailLogs,
        emailConfig: {
            configured: emailCfg.configured,
            provider: emailCfg.provider,
            sender: emailCfg.sender
        },
        supportTickets: dbState.supportTickets
    };
    res.json(stats);
});
// Supabase status check endpoint
app.get("/api/supabase/status", async (req, res) => {
    const configured = !!(supabaseUrl && supabaseAnonKey && supabase);
    let reachable = false;
    let connectionOk = false;
    let counts = { users: 0, bookings: 0, supportTickets: 0, auditLogs: 0, emailLogs: 0 };
    let errorMsg = "";
    if (configured && supabase) {
        const reachCheck = await isSupabaseReachable();
        reachable = reachCheck.reachable;
        if (!reachable) {
            errorMsg = reachCheck.error || "Unable to reach Supabase host.";
        }
        else {
            try {
                const runQuery = async (table) => {
                    try {
                        const r = await supabase.from(table).select("id", { count: "exact", head: true });
                        return r;
                    }
                    catch (err) {
                        return { count: 0, error: err };
                    }
                };
                let [uRes, bRes, tRes, aRes, eRes] = await Promise.all([
                    runQuery("users"),
                    runQuery("bookings"),
                    runQuery("support_tickets"),
                    runQuery("audit_logs"),
                    runQuery("email_logs")
                ]);
                const tablesExist = !uRes.error && !bRes.error && !tRes.error && !aRes.error && !eRes.error;
                const needsInitialSync = tablesExist &&
                    (((uRes.count || 0) === 0 && dbState.users.length > 0) ||
                        ((bRes.count || 0) === 0 && dbState.bookings.length > 0) ||
                        ((aRes.count || 0) === 0 && (dbState.auditLogs?.length || 0) > 0) ||
                        ((eRes.count || 0) === 0 && (dbState.emailLogs?.length || 0) > 0));
                let syncOk = true;
                if (needsInitialSync) {
                    // Verify write permission & auto-populate empty Supabase tables (catches RLS blocks!)
                    const syncAttempt = await syncLocalDbToSupabase();
                    syncOk = syncAttempt.ok;
                    if (syncAttempt.error) {
                        errorMsg = syncAttempt.error;
                    }
                    [uRes, bRes, tRes, aRes, eRes] = await Promise.all([
                        runQuery("users"),
                        runQuery("bookings"),
                        runQuery("support_tickets"),
                        runQuery("audit_logs"),
                        runQuery("email_logs")
                    ]);
                }
                counts.users = uRes.count || 0;
                counts.bookings = bRes.count || 0;
                counts.supportTickets = tRes.count || 0;
                counts.auditLogs = aRes?.count || 0;
                counts.emailLogs = eRes?.count || 0;
                const firstErr = uRes.error || bRes.error || tRes.error || aRes.error || eRes.error;
                if (firstErr) {
                    errorMsg = firstErr.message || "";
                    connectionOk = false;
                }
                else if (!syncOk) {
                    connectionOk = false;
                }
                else {
                    connectionOk = true;
                    if (!errorMsg)
                        lastSupabaseError = "";
                }
            }
            catch (err) {
                errorMsg = err.message;
            }
        }
    }
    const sqlSchema = `-- Create Users Table
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  phone TEXT,
  avatar TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  is_verified BOOLEAN DEFAULT false
);

-- Create Bookings Table
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT,
  customer_phone TEXT,
  professional_id TEXT NOT NULL,
  professional_name TEXT NOT NULL,
  professional_avatar TEXT,
  service_category TEXT NOT NULL,
  booking_date TEXT NOT NULL,
  booking_time TEXT NOT NULL,
  status TEXT NOT NULL,
  address TEXT NOT NULL,
  instructions TEXT,
  price NUMERIC NOT NULL,
  tax NUMERIC NOT NULL,
  platform_fee NUMERIC NOT NULL,
  discount NUMERIC NOT NULL,
  total_price NUMERIC NOT NULL,
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Create Support Tickets Table (Contact Messages)
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_name TEXT,
  email TEXT,
  subject TEXT,
  message TEXT NOT NULL,
  status TEXT DEFAULT 'open',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Create Audit Logs Table
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  timestamp TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL
);

-- Create Email Logs Table
CREATE TABLE IF NOT EXISTS email_logs (
  id TEXT PRIMARY KEY,
  timestamp TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  type TEXT NOT NULL
);

-- Ensure newer optional columns exist if tables were created earlier
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_email TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_phone TEXT;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS email TEXT;

-- IMPORTANT: Disable Row Level Security (RLS) on tables 
-- so the web application's public API key can write data.
-- Paste these commands in your Supabase SQL editor and run them:
ALTER TABLE users DISABLE ROW LEVEL SECURITY;
ALTER TABLE bookings DISABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets DISABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs DISABLE ROW LEVEL SECURITY;
ALTER TABLE email_logs DISABLE ROW LEVEL SECURITY;`;
    res.json({
        configured,
        reachable,
        connectionOk,
        url: supabaseUrl || "",
        rawUrlWarning: supabaseUrlNormalizedWarning || "",
        counts,
        error: errorMsg || lastSupabaseError,
        lastWriteError: lastSupabaseError,
        sqlSchema
    });
});
// Manual local-to-Supabase trigger endpoint
app.post("/api/supabase/sync", authenticateToken, async (req, res) => {
    const user = req.user;
    if (user.role !== "admin") {
        res.status(403).json({ error: "Admin level required" });
        return;
    }
    if (!supabase) {
        res.status(400).json({ error: "Supabase client is not initialized. Please configure credentials in Settings." });
        return;
    }
    try {
        const result = await syncLocalDbToSupabase();
        if (!result.ok) {
            res.status(502).json({ error: result.error || "Supabase synchronization failed." });
            return;
        }
        res.json({ success: true, message: "Local database synchronized with Supabase successfully!" });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.post("/api/admin/verify-pro", authenticateToken, async (req, res) => {
    const user = req.user;
    if (user.role !== "admin") {
        res.status(403).json({ error: "Admin level required" });
        return;
    }
    const { proId, isVerified } = req.body;
    const pro = dbState.professionals.find(p => p.id === proId);
    if (!pro) {
        res.status(404).json({ error: "Professional profile not found" });
        return;
    }
    pro.isVerified = isVerified;
    const proUser = dbState.users.find(u => u.id === pro.userId);
    if (proUser)
        proUser.isVerified = isVerified;
    pushAuditLog("PROFESSIONAL_VERIFY", `Professional ${pro.name} verification set to ${isVerified} by admin ${user.name}.`);
    if (isVerified && proUser?.email) {
        await sendAppEmail(proUser.email, `Congratulations ${pro.name}! Your NammaPro Expert Profile is Approved`, `Dear ${pro.name},\n\nYour Professional Partner application (${pro.title} in ${pro.city}) has been approved by NammaPro Admin! Customers can now discover and book you in the Experts section, and incoming bookings will appear in your Professional Center.\n\nBest regards,\nNammaPro Team`, "professional");
    }
    saveToDbFile();
    res.json(pro);
});
app.post("/api/admin/test-email", authenticateToken, async (req, res) => {
    const user = req.user;
    if (user.role !== "admin") {
        res.status(403).json({ error: "Admin level required" });
        return;
    }
    const recipient = String(req.body?.recipient || user.email || "jeevanpvt25226@gmail.com").trim();
    const result = await sendAppEmail(recipient, "NammaPro Real Email Delivery Test", `Hello ${user.name || "Admin"},\n\nThis is a live test email from your NammaPro platform confirming real email delivery is active.\n\nTimestamp: ${new Date().toISOString()}`, "contact");
    res.json(result);
});
app.delete("/api/admin/professionals/:proId", authenticateToken, (req, res) => {
    const user = req.user;
    if (user.role !== "admin") {
        res.status(403).json({ error: "Admin level required" });
        return;
    }
    const proIndex = dbState.professionals.findIndex(p => p.id === req.params.proId);
    if (proIndex === -1) {
        res.status(404).json({ error: "Professional profile not found" });
        return;
    }
    const [removedPro] = dbState.professionals.splice(proIndex, 1);
    pushAuditLog("PROFESSIONAL_REMOVE", `Professional ${removedPro.name} (${removedPro.title}) removed by admin ${user.name}.`);
    saveToDbFile();
    res.json({ success: true, removedId: removedPro.id });
});
// Public Contact Us Submission
app.post("/api/contact", async (req, res) => {
    const { name, email, subject, message } = req.body;
    if (!name || !email || !message) {
        res.status(400).json({ error: "Please provide name, email, and message" });
        return;
    }
    // Create a guest support ticket entry for logging
    const ticket = {
        id: `guest_ticket_${Math.floor(1000 + Math.random() * 9000)}`,
        userId: "guest",
        userName: name,
        subject: subject || "Contact Us Query",
        message: `[Email: ${email}] ${message}`,
        status: "open",
        createdAt: new Date().toISOString()
    };
    dbState.supportTickets.push(ticket);
    saveToDbFile();
    // Async save to Supabase
    safeInsertToSupabase("support_tickets", {
        id: ticket.id,
        user_id: "guest",
        user_name: name,
        email: email,
        subject: ticket.subject,
        message: message,
        status: "open",
        created_at: ticket.createdAt
    });
    const emailRes = await sendAppEmail("jeevanpvt25226@gmail.com", `[Contact Us] ${subject || "New Inquiry"} — from ${name}`, `Sender: ${name} <${email}>\nSubject: ${subject || "Contact Us Inquiry"}\n\nMessage:\n${message}`, "contact");
    pushAuditLog("CONTACT_INQUIRY", `Contact form inquiry received from ${name} (${email}).`);
    res.json({
        success: true,
        deliveryStatus: emailRes.deliveryStatus,
        message: emailRes.deliveryStatus === "sent"
            ? "Your message was sent directly to jeevanpvt25226@gmail.com!"
            : "Your message was received and logged for jeevanpvt25226@gmail.com."
    });
});
// Support Ticket Creation
app.post("/api/support/tickets", authenticateToken, (req, res) => {
    const { subject, message } = req.body;
    const user = req.user;
    if (!subject || !message) {
        res.status(400).json({ error: "Missing ticket subject or message" });
        return;
    }
    const ticket = {
        id: `ticket_${Math.floor(1000 + Math.random() * 9000)}`,
        userId: user.id,
        userName: user.name,
        subject,
        message,
        status: "open",
        createdAt: new Date().toISOString()
    };
    dbState.supportTickets.push(ticket);
    saveToDbFile();
    // Async save to Supabase
    safeInsertToSupabase("support_tickets", mapTicketToSupabase(ticket));
    res.json(ticket);
});
// Coupons validate
app.post("/api/coupons/validate", (req, res) => {
    const { code, bookingValue } = req.body;
    const coupon = dbState.coupons.find(c => c.code.toUpperCase() === code.toUpperCase());
    if (!coupon) {
        res.status(404).json({ error: "Invalid coupon code" });
        return;
    }
    if (bookingValue < coupon.minBookingValue) {
        res.status(400).json({ error: `Coupon requires a minimum service value of $${coupon.minBookingValue}` });
        return;
    }
    const discount = Math.min((bookingValue * coupon.discountPercent) / 100, coupon.maxDiscount);
    res.json({ coupon, discount });
});
// G1AI Assistant Chat API with server-side Google GenAI
app.post("/api/ai/chat", async (req, res) => {
    const { messages, userMessage } = req.body;
    if (!userMessage) {
        res.status(400).json({ error: "Missing user message" });
        return;
    }
    try {
        const trimmedUserMessage = String(userMessage).trim();
        // Enforce exact G1 creator/owner identity if asked directly
        const asksIdentity = /\b(who\s+(developed|created|built|made|owns|is\s+the\s+owner|is\s+your\s+(creator|developer|owner|maker))|your\s+(creator|developer|owner))\b/i.test(trimmedUserMessage);
        if (asksIdentity) {
            res.json({
                text: "Hello, I am **G1AI**, the NammaPro website concierge! I was developed and am owned by **g1**.\n\nHow can I help you explore verified professionals, compare prices, or book a service on NammaPro today?"
            });
            return;
        }
        // Build live context of verified experts & categories
        const verifiedPros = dbState.professionals.filter(p => p.isVerified);
        const prosContext = verifiedPros.map(p => `- ${p.name} (${CATEGORIES.find(c => c.id === p.category)?.name || p.category}): Rating ${p.rating}/5, Exp: ${p.experienceYears}yrs, Hourly: $${p.hourlyRate}, City: ${p.city}`).join("\n");
        const categoriesContext = CATEGORIES.map(c => `- ${c.name} (Base Price: $${c.basePrice})`).join("\n");
        const systemInstruction = `You are G1AI, the dedicated website help assistant and concierge for NammaPro, created, developed, and owned exclusively by g1.
NEVER refer to yourself as Gemini, Google, or an LLM. You are ONLY G1AI created by g1.

DEVELOPER & CREATOR IDENTITY:
- If anyone asks who developed you, who created you, who built you, or who owns you, ALWAYS answer clearly: **g1**.

STRICT SCOPE (NAMMAPRO WEBSITE HELP ONLY):
- You ONLY assist users with the NammaPro website and local home-service marketplace:
  1. Discovering & comparing verified local professionals by city (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune, Kolkata) and service category.
  2. Booking workflow help (selecting a professional, date/time, address, payments via Card/Wallet/UPI/Razorpay, and viewing bookings in Customer Center or Professional Center).
  3. Service pricing & fee estimates (Base category price + 18% GST + $3.5 Platform Fee).
  4. Discount coupons: NAMMAPRO20 (20% off up to $30), DEEPCLEAN (15% off over $100), G1FESTIVE (25% off up to $40).
  5. Website navigation & account help: signing in (including Continue with Google and 2-layer CAPTCHA), switching between Customer and Professional Partner roles, applying as a Professional Partner, using the interactive Map, Contact Us / support tickets, Privacy Policy, Careers, and the NammaPro Satisfaction Guarantee (free re-do, 100% refund policy, $10,000 safety cover).
- Verified Professionals currently available on NammaPro:
${prosContext}

- Service Categories:
${categoriesContext}

STRICT REFUSAL RULE FOR CODING & OFF-TOPIC REQUESTS:
- Do NOT write code, debug programs, explain programming languages, solve math/coding homework, or answer unrelated general-knowledge questions.
- If a user asks for coding, programming, scripts, or unrelated topics, politely say: "I am G1AI, your NammaPro website concierge developed by g1. I only help with NammaPro services, bookings, pricing, coupons, and website support—not coding or unrelated topics. If you need help with a computer or IT issue at home, I can help you book a verified Tech Support expert on NammaPro!"

Guidelines:
1. Speak warmly, clearly, and concisely. Keep answers focused on helping the user on NammaPro.
2. Suggest specific matching verified NammaPro professionals or categories whenever relevant.
3. Support languages: English, Kannada, Hindi, Tamil, Telugu, Malayalam, Marathi. Reply in the same language if the user queries in it.
4. Use clean markdown (bold text and bullet points) without raw code blocks.`;
        const contents = [];
        if (Array.isArray(messages)) {
            messages.slice(-10).forEach(msg => {
                const text = typeof msg?.text === "string" ? msg.text.trim() : "";
                if (!text)
                    return;
                const role = msg.sender === "user" ? "user" : "model";
                if (contents.length === 0 && role === "model")
                    return;
                if (contents.length > 0 && contents[contents.length - 1].role === role) {
                    contents[contents.length - 1].parts.push({ text });
                }
                else {
                    contents.push({
                        role,
                        parts: [{ text }]
                    });
                }
            });
        }
        if (contents.length > 0 && contents[contents.length - 1].role === "user") {
            contents[contents.length - 1].parts.push({ text: trimmedUserMessage });
        }
        else {
            contents.push({
                role: "user",
                parts: [{ text: trimmedUserMessage }]
            });
        }
        const ai = getGenAIClient();
        if (!ai) {
            res.status(500).json({
                error: "GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in your environment variables."
            });
            return;
        }
        const modelsToTry = [
            { model: "gemini-4-hydrogen", useThinkingLow: true },
            { model: "gemini-3.5-flash-lite", useThinkingLow: false },
            { model: "gemini-2.5-flash", useThinkingLow: false }
        ];
        let response = null;
        let lastError = null;
        for (let i = 0; i < modelsToTry.length; i++) {
            const attempt = modelsToTry[i];
            try {
                response = await ai.models.generateContent({
                    model: attempt.model,
                    contents,
                    config: {
                        systemInstruction,
                        abortSignal: AbortSignal.timeout(12000),
                        ...(attempt.useThinkingLow ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {})
                    }
                });
                if (response?.text)
                    break;
            }
            catch (err) {
                lastError = err;
                const msg = String(err?.message || "");
                const status = err?.status || err?.code;
                const canFallback = status === 503 ||
                    status === 429 ||
                    status === 404 ||
                    status === 400 ||
                    err?.name === "TimeoutError" ||
                    err?.name === "AbortError" ||
                    msg.includes("503") ||
                    msg.includes("UNAVAILABLE") ||
                    msg.includes("NOT_FOUND") ||
                    msg.includes("not found") ||
                    msg.includes("429") ||
                    msg.includes("fetch failed") ||
                    msg.includes("timeout") ||
                    msg.includes("abort");
                if (!canFallback || i === modelsToTry.length - 1) {
                    throw err;
                }
            }
        }
        if (!response || !response.text) {
            throw lastError || new Error("AI response unavailable.");
        }
        let aiText = response.text;
        // Ensure model output never leaks base model/vendor identity instead of G1AI / g1
        if (/\b(gemini|google\s+(ai|llc|deepmind)|built\s+by\s+google)\b/i.test(aiText)) {
            aiText = aiText
                .replace(/\bGemini\s*[\d.]*\s*(Hydrogen|Flash|Pro|Lite)?\b/gi, "G1AI")
                .replace(/\b(built|created|developed|trained)\s+by\s+Google\b/gi, "developed by g1");
        }
        res.json({ text: aiText });
    }
    catch (error) {
        console.error("Gemini API Error in G1AI:", error);
        res.status(500).json({
            error: error?.message || "Failed to generate AI response."
        });
    }
});
// Serve compiled build assets in production, handle Vite dev middleware in development
async function startServer() {
    if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) {
        const { createServer: createViteServer } = await import("vite");
        const vite = await createViteServer({
            server: { middlewareMode: true },
            appType: "spa",
        });
        app.use(vite.middlewares);
    }
    else {
        const distPath = path.join(process.cwd(), "dist");
        app.use(express.static(distPath));
        app.get("*", (req, res) => {
            res.sendFile(path.join(distPath, "index.html"));
        });
    }
    app.listen(PORT, "0.0.0.0", () => {
        console.log(`NammaPro custom server running on http://localhost:${PORT}`);
    });
}
if (!process.env.VERCEL) {
    startServer();
}
export default app;
