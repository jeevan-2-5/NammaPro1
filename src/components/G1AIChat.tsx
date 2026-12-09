import React, { useState, useEffect, useRef } from "react";
import {
  MessageSquare,
  X,
  Send,
  Mic,
  Volume2,
  VolumeX,
  Bot,
  AlertCircle,
  Sparkles,
  Copy,
  Check,
  Maximize2,
  Minimize2,
  RotateCcw,
  Code
} from "lucide-react";
import { fetchApi } from "../lib/api";
import { ChatMessage } from "../types";
import { motion, AnimatePresence } from "motion/react";

interface G1AIChatProps {
  onQuickBook?: (category: string, proId?: string) => void;
}

// Sub-component for rendering full Markdown text with Code block copy buttons & formatting
function RenderMarkdownMessage({ text }: { text: string }) {
  const [copiedCodeIdx, setCopiedCodeIdx] = useState<number | null>(null);

  const handleCopyCode = (codeText: string, idx: number) => {
    navigator.clipboard.writeText(codeText);
    setCopiedCodeIdx(idx);
    setTimeout(() => setCopiedCodeIdx(null), 2000);
  };

  // Split content by code block delimiters (```)
  const codeBlockRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  let codeIdx = 0;

  while ((match = codeBlockRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: "text", content: text.substring(lastIndex, match.index) });
    }
    parts.push({
      type: "code",
      language: match[1] || "code",
      code: match[2].trim(),
      index: codeIdx++
    });
    lastIndex = codeBlockRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push({ type: "text", content: text.substring(lastIndex) });
  }

  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {parts.map((part, pIdx) => {
        if (part.type === "code") {
          return (
            <div key={pIdx} className="my-3 rounded-xl bg-slate-900 border border-slate-800 text-slate-100 font-mono text-xs overflow-hidden shadow-md">
              <div className="flex items-center justify-between px-3 py-1.5 bg-slate-950/80 border-b border-slate-800 text-[11px] text-slate-400 font-sans">
                <span className="flex items-center gap-1 font-semibold text-indigo-400">
                  <Code className="w-3.5 h-3.5" />
                  {part.language || "Code"}
                </span>
                <button
                  onClick={() => handleCopyCode(part.code || "", part.index!)}
                  className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer text-[10px] bg-slate-800/80 hover:bg-slate-700 px-2 py-0.5 rounded"
                >
                  {copiedCodeIdx === part.index ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400 font-medium">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 overflow-x-auto leading-relaxed select-all">
                <code>{part.code}</code>
              </pre>
            </div>
          );
        }

        // Render standard rich text lines
        const lines = (part.content || "").split("\n");
        return (
          <div key={pIdx} className="space-y-1.5">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} className="h-1" />;

              // Headings
              if (trimmed.startsWith("### ")) {
                return (
                  <h4 key={lIdx} className="font-bold text-base text-slate-900 dark:text-white mt-2 mb-1">
                    {trimmed.replace(/^###\s+/, "")}
                  </h4>
                );
              }
              if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
                return (
                  <h3 key={lIdx} className="font-extrabold text-lg text-indigo-600 dark:text-indigo-400 mt-3 mb-1">
                    {trimmed.replace(/^#+\s+/, "")}
                  </h3>
                );
              }

              // Bullet points
              if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
                const bulletContent = trimmed.replace(/^[-*]\s+/, "");
                return (
                  <div key={lIdx} className="flex items-start gap-2 ml-1 text-slate-700 dark:text-slate-200">
                    <span className="text-indigo-500 font-bold text-xs mt-1">•</span>
                    <span dangerouslySetInnerHTML={{ __html: formatInlineMarkdown(bulletContent) }} />
                  </div>
                );
              }

              // Numbered lists
              const numMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
              if (numMatch) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 ml-1 text-slate-700 dark:text-slate-200">
                    <span className="font-bold text-xs text-indigo-600 dark:text-indigo-400 mt-0.5">{numMatch[1]}.</span>
                    <span dangerouslySetInnerHTML={{ __html: formatInlineMarkdown(numMatch[2]) }} />
                  </div>
                );
              }

              // Standard line
              return (
                <p key={lIdx} className="text-slate-800 dark:text-slate-100" dangerouslySetInnerHTML={{ __html: formatInlineMarkdown(line) }} />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// Inline markdown string replacements
function formatInlineMarkdown(str: string): string {
  let res = str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  // Bold **text**
  res = res.replace(/\*\*(.*?)\*\*/g, "<strong class='font-bold text-slate-900 dark:text-white'>$1</strong>");
  // Italic *text*
  res = res.replace(/\*(.*?)\*/g, "<em class='italic'>$1</em>");
  // Inline code `code`
  res = res.replace(/`(.*?)`/g, "<code class='bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-indigo-600 dark:text-indigo-300 font-mono text-[12px]'>$1</code>");
  // Currency prices
  res = res.replace(/\$(\d+)/g, "<span class='font-mono font-bold text-teal-600 dark:text-teal-400'>$$$1</span>");
  return res;
}

export default function G1AIChat({ onQuickBook }: G1AIChatProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "init",
      sender: "g1ai",
      text: "Hello, I am G1AI. I am your 24/7 NammaPro website concierge! I can help you find verified local experts, estimate booking prices, apply discount coupons, or answer questions about bookings and support.",
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      suggestions: [
        "Recommend top cleaning experts",
        "How much does plumbing cost?",
        "Show active NammaPro coupons",
        "How do I book a service?"
      ]
    }
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeakingEnabled, setIsSpeakingEnabled] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const handleCopyMessage = (msgText: string, msgId: string) => {
    navigator.clipboard.writeText(msgText);
    setCopiedMessageId(msgId);
    setTimeout(() => setCopiedMessageId(null), 2000);
  };

  const handleClearHistory = () => {
    setMessages([
      {
        id: `init_${Date.now()}`,
        sender: "g1ai",
        text: "Hello, I am G1AI. Chat history cleared. How can I help you with NammaPro services, bookings, pricing, or support today?",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        suggestions: [
          "Find electricians near me",
          "Book home cleaning",
          "Show active NammaPro coupons",
          "What is the Satisfaction Guarantee?"
        ]
      }
    ]);
  };

  // Handle Speech Synthesis (Voice Output)
  const speakResponse = (text: string) => {
    if (!isSpeakingEnabled) return;
    try {
      window.speechSynthesis.cancel();
      // Remove basic markdown elements for cleaner speech
      const cleanText = text.replace(/```[\s\S]*?```/g, "code block omitted").replace(/\*\*|\*|#|-/g, "");
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.rate = 1.0;
      utterance.pitch = 1.1;
      
      const voices = window.speechSynthesis.getVoices();
      const premiumVoice = voices.find(v => v.name.includes("Google") || v.name.includes("Natural") || v.lang.startsWith("en"));
      if (premiumVoice) utterance.voice = premiumVoice;

      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.warn("Speech synthesis error", e);
    }
  };

  // Simulates Voice Recognition (Speech to Text)
  const handleVoiceInput = () => {
    if (isListening) {
      setIsListening(false);
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setIsListening(true);
      const simulatedPhrases = [
        "Recommend top cleaning experts in Bengaluru",
        "How much does AC repair cost?",
        "Show active NammaPro coupons",
        "How do I view my bookings in Customer Center?"
      ];
      const randomPhrase = simulatedPhrases[Math.floor(Math.random() * simulatedPhrases.length)];
      
      setTimeout(() => {
        setInput(randomPhrase);
        setIsListening(false);
      }, 2500);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.lang = "en-IN";
      recognition.interimResults = false;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onerror = () => {
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInput(transcript);
      };

      recognition.start();
    } catch (err) {
      setIsListening(false);
    }
  };

  const handleSendMessage = async (customMessage?: string) => {
    const textToSend = customMessage || input;
    if (!textToSend.trim()) return;

    // Add user message
    const userMsgId = `user_${Date.now()}`;
    const userMsg: ChatMessage = {
      id: userMsgId,
      sender: "user",
      text: textToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMsg]);
    if (!customMessage) setInput("");
    setIsLoading(true);

    try {
      const chatHistory = messages.map(m => ({
        sender: m.sender,
        text: m.text
      }));

      const res = await fetchApi("/api/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          messages: chatHistory,
          userMessage: textToSend
        })
      });

      const aiMsgId = `g1ai_${Date.now()}`;
      const aiResponseText = res.text;

      // Scan response for trigger elements to provide custom UI actions
      let computedSuggestions: string[] = [];
      if (aiResponseText.toLowerCase().includes("cleaning")) {
        computedSuggestions.push("Book Home Cleaning now");
      }
      if (aiResponseText.toLowerCase().includes("tutor")) {
        computedSuggestions.push("Book Expert Tutor");
      }
      if (aiResponseText.toLowerCase().includes("coupon")) {
        computedSuggestions.push("Apply Coupon NAMMAPRO20");
      }
      if (computedSuggestions.length === 0) {
        computedSuggestions = ["Find electricians", "View AC mechanics", "Show active coupons"];
      }

      const aiMsg: ChatMessage = {
        id: aiMsgId,
        sender: "g1ai",
        text: aiResponseText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        suggestions: computedSuggestions
      };

      setMessages(prev => [...prev, aiMsg]);
      speakResponse(aiResponseText);

    } catch (error: any) {
      const failMsg: ChatMessage = {
        id: `g1ai_fail_${Date.now()}`,
        sender: "g1ai",
        text: `Hello, I am G1AI. I encountered an issue connecting to the AI service (${error?.message || "network error"}). Please try again in a moment, or type 'Book Home Cleaning' / 'Apply Coupon NAMMAPRO20'.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages(prev => [...prev, failMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSuggestionClick = (suggestion: string) => {
    if (suggestion.includes("Book Home Cleaning")) {
      if (onQuickBook) onQuickBook("cleaning");
      setIsOpen(false);
      return;
    }
    if (suggestion.includes("Book Expert Tutor")) {
      if (onQuickBook) onQuickBook("tutor");
      setIsOpen(false);
      return;
    }
    handleSendMessage(suggestion);
  };

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {/* Floating Action Button */}
      <motion.button
        id="g1ai-chat-bubble-btn"
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-center w-14 h-14 bg-gradient-to-tr from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white rounded-full shadow-[0_8px_30px_rgb(79,70,229,0.4)] border border-indigo-400/30 cursor-pointer relative group"
      >
        {isOpen ? (
          <X className="w-6 h-6" />
        ) : (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-7 h-7 transition-transform duration-200 group-hover:scale-105"
            aria-hidden="true"
          >
            <path
              d="M12 3.2C6.8 3.2 2.6 6.95 2.6 11.6C2.6 13.8 3.55 15.8 5.1 17.3L4.15 20.6C4.03 21.01 4.43 21.37 4.82 21.22L8.52 19.83C9.62 20.13 10.8 20.3 12 20.3C17.2 20.3 21.4 16.55 21.4 11.9C21.4 7.25 17.2 3.2 12 3.2Z"
              fill="currentColor"
              fillOpacity="0.18"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="8.6" cy="11.7" r="1.25" fill="currentColor" />
            <circle cx="12" cy="11.7" r="1.25" fill="currentColor" />
            <circle cx="15.4" cy="11.7" r="1.25" fill="currentColor" />
          </svg>
        )}
        <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-teal-500"></span>
        </span>
        
        {/* Hover Label */}
        <div className="absolute right-16 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs font-semibold py-1.5 px-3 rounded-lg shadow-md border border-slate-200 dark:border-slate-800 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-300 whitespace-nowrap">
          Ask G1AI (Full AI Concierge)
        </div>
      </motion.button>

      {/* Chat Window */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            id="g1ai-chat-window"
            initial={{ opacity: 0, y: 30, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.92 }}
            transition={{ type: "spring", stiffness: 300, damping: 25 }}
            className={`absolute bottom-20 right-0 ${
              isExpanded
                ? "w-[calc(100vw-2rem)] sm:w-[680px] md:w-[760px] h-[82vh] max-h-[750px]"
                : "w-[calc(100vw-2rem)] sm:w-[440px] h-[72vh] max-h-[600px]"
            } bg-white dark:bg-slate-950 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.35)] border border-slate-200 dark:border-slate-800/80 overflow-hidden flex flex-col transition-all duration-300`}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 p-3.5 text-white flex items-center justify-between border-b border-indigo-500/20">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 bg-white/15 rounded-full flex items-center justify-center border border-white/20 shadow-inner">
                  <Bot className="w-5 h-5 text-yellow-300 animate-pulse" />
                </div>
                <div>
                  <h3 className="font-bold text-sm leading-tight flex items-center gap-1.5">
                    G1AI Assistant
                    <span className="bg-yellow-400/20 text-yellow-200 border border-yellow-300/30 text-[9.5px] px-1.5 py-0.2 rounded-full font-semibold">
                      Concierge
                    </span>
                  </h3>
                  <p className="text-[11px] text-indigo-100/90">NammaPro Website Help & Booking Support</p>
                </div>
              </div>
              
              <div className="flex items-center gap-1">
                {/* Expand / Restore Window Toggle */}
                <button
                  id="g1ai-expand-window-btn"
                  onClick={() => setIsExpanded(!isExpanded)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition-colors cursor-pointer hidden sm:block"
                  title={isExpanded ? "Restore compact view" : "Expand widescreen view"}
                >
                  {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>

                {/* Clear Chat Button */}
                <button
                  id="g1ai-clear-history-btn"
                  onClick={handleClearHistory}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
                  title="Clear conversation history"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                {/* Voice Speaker Control */}
                <button
                  id="g1ai-voice-speaker-toggle"
                  onClick={() => setIsSpeakingEnabled(!isSpeakingEnabled)}
                  className={`p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer ${
                    isSpeakingEnabled ? "text-yellow-300" : "text-white/60"
                  }`}
                  title={isSpeakingEnabled ? "Voice output: ON" : "Voice output: OFF"}
                >
                  {isSpeakingEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>

                {/* Close Button */}
                <button
                  id="g1ai-chat-close"
                  onClick={() => setIsOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>
            </div>

            {/* Support Notification Banner */}
            <div className="bg-slate-100/80 dark:bg-slate-900 px-3.5 py-1.5 border-b border-slate-200/60 dark:border-slate-800/60 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Ask about <strong className="text-indigo-600 dark:text-indigo-400">NammaPro services</strong> — bookings, pricing, coupons, or support!
                </p>
              </div>
              <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">Multilingual Ready</span>
            </div>

            {/* Messages Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/60 dark:bg-slate-950">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl p-3.5 text-sm shadow-sm relative group ${
                      msg.sender === "user"
                        ? "bg-indigo-600 text-white rounded-br-none"
                        : "bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-none"
                    }`}
                  >
                    {/* Content text */}
                    <div>
                      {msg.sender === "user" ? (
                        <p className="leading-relaxed font-medium whitespace-pre-wrap">{msg.text}</p>
                      ) : (
                        <RenderMarkdownMessage text={msg.text} />
                      )}
                    </div>
                    
                    {/* Footer Row: Timestamp & Copy message action */}
                    <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/50 flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500">
                      <span>{msg.sender === "g1ai" ? "G1AI Model" : "You"}</span>
                      <div className="flex items-center gap-2">
                        {msg.sender === "g1ai" && (
                          <button
                            onClick={() => handleCopyMessage(msg.text, msg.id)}
                            className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors flex items-center gap-1 cursor-pointer"
                            title="Copy response"
                          >
                            {copiedMessageId === msg.id ? (
                              <span className="text-emerald-500 font-bold flex items-center gap-0.5">
                                <Check className="w-3 h-3" /> Copied
                              </span>
                            ) : (
                              <span className="flex items-center gap-0.5 opacity-80 hover:opacity-100">
                                <Copy className="w-3 h-3" /> Copy
                              </span>
                            )}
                          </button>
                        )}
                        <span>{msg.timestamp}</span>
                      </div>
                    </div>

                    {/* Suggestions within bubble */}
                    {msg.suggestions && msg.suggestions.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap gap-1.5">
                        {msg.suggestions.map((suggestion, idx) => (
                          <button
                            key={idx}
                            onClick={() => handleSuggestionClick(suggestion)}
                            className="bg-indigo-50/60 hover:bg-indigo-100 dark:bg-slate-950 dark:hover:bg-slate-800 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 border border-indigo-200/50 dark:border-slate-800 px-2.5 py-1 rounded-lg transition-all active:scale-95 cursor-pointer shadow-2xs"
                          >
                            {suggestion}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Typing Loader Skeleton */}
              {isLoading && (
                <div className="flex justify-start">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl rounded-bl-none px-4 py-3 text-sm flex items-center gap-2 shadow-sm">
                    <Sparkles className="w-4 h-4 text-indigo-500 animate-spin" />
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">G1AI is thinking...</span>
                    <div className="flex gap-1 ml-1">
                      <span className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-bounce" style={{ animationDelay: "0ms" }}></span>
                      <span className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-bounce" style={{ animationDelay: "150ms" }}></span>
                      <span className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-bounce" style={{ animationDelay: "300ms" }}></span>
                    </div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Topic Chips */}
            <div className="px-3 py-1.5 bg-slate-100 dark:bg-slate-900 border-t border-slate-200/60 dark:border-slate-800 flex gap-1.5 overflow-x-auto text-[11px] no-scrollbar">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSendMessage("Who are the top rated cleaning professionals in Bengaluru?")}
                className="shrink-0 px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer font-medium transition-all disabled:opacity-50"
              >
                🧹 Home Cleaning
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSendMessage("Find verified electricians and their rates")}
                className="shrink-0 px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer font-medium transition-all disabled:opacity-50"
              >
                ⚡ Electricians
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSendMessage("Show me active NammaPro discount coupons")}
                className="shrink-0 px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer font-medium transition-all disabled:opacity-50"
              >
                🎟️ Discount Coupons
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSendMessage("How do I book a service and pay on NammaPro?")}
                className="shrink-0 px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer font-medium transition-all disabled:opacity-50"
              >
                ❓ Booking Help
              </button>
            </div>

            {/* Input Form Footer */}
            <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-950 flex gap-2">
              <button
                id="g1ai-mic-btn"
                onClick={handleVoiceInput}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                  isListening
                    ? "bg-red-500 text-white border-red-500 animate-pulse scale-105 shadow-md"
                    : "bg-slate-50 hover:bg-slate-100 text-slate-600 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-800"
                }`}
                title="Speak to G1AI"
              >
                <Mic className="w-4.5 h-4.5" />
              </button>

              <div className="flex-1 relative flex items-center">
                <input
                  id="g1ai-chat-input"
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSendMessage();
                  }}
                  placeholder={isListening ? "Listening..." : "Ask about NammaPro services, bookings, coupons..."}
                  className="w-full pl-3 pr-10 py-2.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-1.5 focus:ring-indigo-500 focus:bg-white dark:focus:bg-slate-900 transition-all font-medium"
                  disabled={isLoading}
                />
                
                <button
                  id="g1ai-submit-btn"
                  onClick={() => handleSendMessage()}
                  disabled={!input.trim() || isLoading}
                  className="absolute right-2 text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer p-1"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

