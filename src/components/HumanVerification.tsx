import React, { useState, useEffect, useRef, useCallback } from "react";
import { ShieldCheck, RefreshCw, Check, AlertTriangle, Lock } from "lucide-react";

interface HumanVerificationProps {
  onVerify: (verified: boolean) => void;
  actionLabel?: string;
}

type VerifyStatus = "idle" | "checking" | "captcha" | "verified" | "blocked";

const CAPTCHA_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateCaptchaCode(length = 6): string {
  let code = "";
  const array = new Uint32Array(length);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(array);
    for (let i = 0; i < length; i++) {
      code += CAPTCHA_CHARS[array[i] % CAPTCHA_CHARS.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      code += CAPTCHA_CHARS[Math.floor(Math.random() * CAPTCHA_CHARS.length)];
    }
  }
  return code;
}

export default function HumanVerification({ onVerify, actionLabel = "proceed" }: HumanVerificationProps) {
  const [status, setStatus] = useState<VerifyStatus>("idle");
  const [honeypot, setHoneypot] = useState("");
  const [captchaCode, setCaptchaCode] = useState<string>(() => generateCaptchaCode(6));
  const [userInput, setUserInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mountedAtRef = useRef<number>(Date.now());
  const hadPointerActivityRef = useRef<boolean>(false);
  const checkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedAtRef.current = Date.now();
    hadPointerActivityRef.current = false;

    const markHumanActivity = () => {
      hadPointerActivityRef.current = true;
    };

    window.addEventListener("pointermove", markHumanActivity, { passive: true });
    window.addEventListener("keydown", markHumanActivity, { passive: true });
    window.addEventListener("touchstart", markHumanActivity, { passive: true });

    return () => {
      window.removeEventListener("pointermove", markHumanActivity);
      window.removeEventListener("keydown", markHumanActivity);
      window.removeEventListener("touchstart", markHumanActivity);
      if (checkTimerRef.current) clearTimeout(checkTimerRef.current);
    };
  }, []);

  const drawCaptchaCanvas = useCallback((code: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, "#0f172a");
    grad.addColorStop(1, "#1e293b");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Noise curves to deter OCR bots
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = `rgba(${100 + Math.random() * 140}, ${140 + Math.random() * 100}, 255, 0.35)`;
      ctx.lineWidth = 1 + Math.random() * 1.4;
      ctx.beginPath();
      ctx.moveTo(Math.random() * width * 0.25, Math.random() * height);
      ctx.bezierCurveTo(
        width * 0.33,
        Math.random() * height,
        width * 0.66,
        Math.random() * height,
        width * (0.75 + Math.random() * 0.25),
        Math.random() * height
      );
      ctx.stroke();
    }

    // Interference dots
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.12 + Math.random() * 0.25})`;
      ctx.beginPath();
      ctx.arc(Math.random() * width, Math.random() * height, 1 + Math.random() * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distorted rotated characters (never rendered as DOM text)
    const palette = ["#facc15", "#38bdf8", "#34d399", "#f87171", "#e2e8f0", "#fb923c"];
    const step = (width - 28) / code.length;

    for (let i = 0; i < code.length; i++) {
      const char = code[i];
      const x = 18 + i * step + (Math.random() * 4 - 2);
      const y = height / 2 + 7 + (Math.random() * 8 - 4);
      const angle = (Math.random() - 0.5) * 0.48;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.font = `bold ${20 + Math.floor(Math.random() * 4)}px "Courier New", monospace`;
      ctx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 2;
      ctx.fillText(char, 0, 0);
      ctx.restore();
    }
  }, []);

  useEffect(() => {
    if (status === "captcha") {
      drawCaptchaCanvas(captchaCode);
    }
  }, [status, captchaCode, drawCaptchaCanvas]);

  const refreshCaptcha = () => {
    const nextCode = generateCaptchaCode(6);
    setCaptchaCode(nextCode);
    setUserInput("");
    setErrorMsg(null);
    if (status === "verified") {
      setStatus("captcha");
      onVerify(false);
    }
  };

  const resetAll = () => {
    if (checkTimerRef.current) clearTimeout(checkTimerRef.current);
    const nextCode = generateCaptchaCode(6);
    setCaptchaCode(nextCode);
    setUserInput("");
    setErrorMsg(null);
    setHoneypot("");
    setAttempts(0);
    setStatus("idle");
    mountedAtRef.current = Date.now();
    onVerify(false);
  };

  const handleRobotCheckboxClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (status === "verified" || status === "checking" || status === "captcha") return;

    // 1. Honeypot trap check
    if (honeypot.trim().length > 0) {
      setStatus("blocked");
      setErrorMsg("Automated input detected. Verification blocked.");
      onVerify(false);
      return;
    }

    // 2. Reject untrusted synthetic script events
    if (e.isTrusted === false) {
      setStatus("blocked");
      setErrorMsg("Untrusted automated click detected. Please verify manually.");
      onVerify(false);
      return;
    }

    // 3. Timing & pointer telemetry check
    const elapsedMs = Date.now() - mountedAtRef.current;
    if (elapsedMs < 120 && !hadPointerActivityRef.current) {
      setStatus("blocked");
      setErrorMsg("Bot-speed interaction detected. Wait a moment and try again.");
      onVerify(false);
      return;
    }

    setErrorMsg(null);
    setStatus("checking");

    checkTimerRef.current = setTimeout(() => {
      const freshCode = generateCaptchaCode(6);
      setCaptchaCode(freshCode);
      setUserInput("");
      setStatus("captcha");
      onVerify(false);
    }, 450);
  };

  const handleVerifyCaptchaCode = () => {
    if (honeypot.trim().length > 0) {
      setStatus("blocked");
      setErrorMsg("Automated submission blocked.");
      onVerify(false);
      return;
    }

    const cleaned = userInput.trim().toUpperCase();
    if (!cleaned) {
      setErrorMsg("Please enter the security code shown in the image.");
      return;
    }

    if (cleaned === captchaCode) {
      setStatus("verified");
      setErrorMsg(null);
      onVerify(true);
    } else {
      const nextAttempts = attempts + 1;
      setAttempts(nextAttempts);
      const nextCode = generateCaptchaCode(6);
      setCaptchaCode(nextCode);
      setUserInput("");
      onVerify(false);
      setErrorMsg(
        nextAttempts >= 3
          ? "Multiple incorrect attempts. Generated a new security code."
          : "Code did not match. Please enter the new characters."
      );
    }
  };

  return (
    <div className="relative bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-white/10 rounded-xl p-3.5 shadow-sm space-y-3">
      {/* Hidden Honeypot input to catch automated scrapers/bots */}
      <div className="absolute -left-[9999px] w-px h-px overflow-hidden opacity-0 pointer-events-none" aria-hidden="true">
        <label htmlFor="np-website-field">Website</label>
        <input
          id="np-website-field"
          type="text"
          name="website_url"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
        />
      </div>

      {/* Layer 1: "I'm not a robot" Checkbox */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            id="robot-verify-checkbox"
            type="button"
            role="checkbox"
            aria-checked={status === "verified" || status === "captcha"}
            aria-label={`Verify you are not a robot to ${actionLabel}`}
            onClick={handleRobotCheckboxClick}
            disabled={status === "checking" || status === "captcha" || status === "verified"}
            className={`w-7 h-7 rounded-md border-2 flex items-center justify-center transition-all shrink-0 ${
              status === "verified"
                ? "bg-emerald-500 border-emerald-500 text-white shadow-sm shadow-emerald-500/30"
                : status === "captcha"
                ? "bg-blue-600 border-blue-600 text-white"
                : status === "checking"
                ? "bg-blue-500/10 border-blue-500"
                : status === "blocked"
                ? "bg-rose-500/10 border-rose-500 text-rose-500 cursor-pointer"
                : "bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-600 hover:border-blue-500 cursor-pointer"
            }`}
          >
            {status === "checking" && (
              <span className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            )}
            {(status === "verified" || status === "captcha") && <Check className="w-4 h-4 stroke-[3]" />}
            {status === "blocked" && <AlertTriangle className="w-3.5 h-3.5" />}
          </button>

          <div className="leading-tight">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
              {status === "verified"
                ? "Verified — Human Confirmed"
                : status === "captcha"
                ? "Step 2: Enter Security CAPTCHA"
                : status === "checking"
                ? "Checking browser & pointer telemetry..."
                : "I'm not a robot"}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">
              {status === "verified"
                ? `2-layer protection passed to ${actionLabel}`
                : status === "captcha"
                ? "Type the distorted characters below to confirm"
                : "2-layer bot & attack protection"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right hidden sm:block">
            <div className="flex items-center justify-end gap-1 text-[10px] font-extrabold text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-500" />
              <span>reCAPTCHA</span>
            </div>
            <span className="text-[9px] text-slate-400 dark:text-slate-500 block">NammaPro Shield</span>
          </div>
          {status !== "idle" && (
            <button
              type="button"
              id="refresh-captcha-btn"
              onClick={resetAll}
              className="p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-white/10 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              title="Reset security check"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Layer 2: Distorted Canvas CAPTCHA Entry */}
      {status === "captcha" && (
        <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <canvas
              ref={canvasRef}
              width={196}
              height={46}
              className="rounded-lg border border-slate-300/40 dark:border-white/10 select-none shrink-0"
              aria-label="Security CAPTCHA image"
            />
            <button
              type="button"
              onClick={refreshCaptcha}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-slate-200/60 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold transition-colors cursor-pointer"
              title="New CAPTCHA code"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>New Code</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                id="captcha-code-input"
                type="text"
                maxLength={6}
                value={userInput}
                onChange={(e) => {
                  setUserInput(e.target.value.toUpperCase());
                  if (errorMsg) setErrorMsg(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleVerifyCaptchaCode();
                  }
                }}
                placeholder="Enter 6-char code"
                autoComplete="off"
                className="w-full pl-8 pr-3 py-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs font-mono font-bold tracking-widest uppercase border border-slate-300/70 dark:border-white/15 rounded-lg focus:outline-none focus:ring-1.5 focus:ring-blue-500"
              />
            </div>
            <button
              id="captcha-verify-btn"
              type="button"
              onClick={handleVerifyCaptchaCode}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-all active:scale-95 cursor-pointer shrink-0"
            >
              Verify
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="text-[11px] font-medium text-rose-500 dark:text-rose-400">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
