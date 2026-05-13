"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { API_BASE, fetchWithAuth } from "../lib/auth";

type Message = {
  role: "user" | "assistant";
  content: string;
};

type Session = {
  sessionId: string;
  messageCount: number;
  lastMessage: string | null;
  createdAt: string;
};

const SUGGESTED_PROMPTS = [
  "What were my top products last month?",
  "Show me the hiring funnel summary",
  "Which sales channel performs best?",
  "What is the total revenue this year?",
];

const SESSION_KEY = "assistant-session-id";

function getOrCreateSessionId(): string {
  if (typeof window === "undefined") return "";
  const stored = localStorage.getItem(SESSION_KEY);
  if (stored) return stored;
  const id = crypto.randomUUID();
  localStorage.setItem(SESSION_KEY, id);
  return id;
}

function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function ChatWidget({ alwaysShow = false }: { alwaysShow?: boolean }) {
  const pathname = usePathname();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [sessions, setSessions] = useState<Session[]>([]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setSessionId(getOrCreateSessionId());
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    async function loadCurrentSession() {
      try {
        const res = await fetchWithAuth(`${API_BASE}/assistant/sessions/${sessionId}/messages`, {});
        if (res.ok) {
          const data = await res.json() as { messages: Message[] };
          setMessages(data.messages);
        }
      } catch {
        // silent — just start fresh
      }
    }
    void loadCurrentSession();
  }, [sessionId]);

  useEffect(() => {
    if (open && view === "chat") inputRef.current?.focus();
  }, [open, view]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || loading || !sessionId) return;

      setMessages((prev) => [...prev, { role: "user", content: trimmed }]);
      setInput("");
      setLoading(true);
      setError(null);

      try {
        const res = await fetchWithAuth(`${API_BASE}/assistant/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, message: trimmed }),
        });

        if (!res.ok) {
          const body = await res.json().catch(() => null) as { message?: string } | null;
          throw new Error(body?.message ?? `Request failed (${res.status})`);
        }

        const data = await res.json() as { reply: string };
        setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
      } catch (err) {
        setError((err as Error).message);
        setMessages((prev) => prev.slice(0, -1));
      } finally {
        setLoading(false);
      }
    },
    [sessionId, loading],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const handleNewSession = () => {
    const id = crypto.randomUUID();
    localStorage.setItem(SESSION_KEY, id);
    setSessionId(id);
    setMessages([]);
    setError(null);
    setView("chat");
  };

  const openHistory = async () => {
    setView("history");
    setHistoryLoading(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/assistant/sessions`, {});
      if (res.ok) {
        const data = await res.json() as Session[];
        setSessions(data);
      }
    } catch {
      // silent
    } finally {
      setHistoryLoading(false);
    }
  };

  const loadSession = async (sid: string) => {
    setSessionLoading(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/assistant/sessions/${sid}/messages`, {});
      if (res.ok) {
        const data = await res.json() as { messages: Message[] };
        localStorage.setItem(SESSION_KEY, sid);
        setSessionId(sid);
        setMessages(data.messages);
        setError(null);
        setView("chat");
      }
    } catch {
      // silent
    } finally {
      setSessionLoading(false);
    }
  };

  const isHiddenPath =
    pathname === "/" ||
    pathname.startsWith("/onboarding") ||
    pathname.startsWith("/auth");
  if (!alwaysShow && isHiddenPath) return null;

  return (
    <>
      <button
        className="chat-widget-bubble"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close assistant" : "Open data assistant"}
        aria-expanded={open ? "true" : "false"}
      >
        {open ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        ) : (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        )}
      </button>

      {open && (
        <div className="chat-widget-panel" role="dialog" aria-label="Data Assistant" aria-modal="false">
          <div className="chat-widget-header">
            <span className="chat-widget-title">
              <span className="chat-widget-title-dot" aria-hidden="true" />
              {view === "history" ? "Chat History" : "Data Assistant"}
            </span>
            <div className="chat-widget-header-actions">
              {view === "chat" ? (
                <>
                  <button
                    className="chat-widget-icon-btn"
                    onClick={() => void openHistory()}
                    title="View history"
                    aria-label="View conversation history"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 8v4l3 3" />
                      <circle cx="12" cy="12" r="10" />
                    </svg>
                  </button>
                  <button
                    className="chat-widget-icon-btn"
                    onClick={handleNewSession}
                    title="New conversation"
                    aria-label="Start new conversation"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="1 4 1 10 7 10" />
                      <path d="M3.51 15a9 9 0 1 0 .49-3.01" />
                    </svg>
                  </button>
                </>
              ) : (
                <button
                  className="chat-widget-icon-btn"
                  onClick={() => setView("chat")}
                  title="Back to chat"
                  aria-label="Back to chat"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
              )}
              <button
                className="chat-widget-icon-btn"
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          </div>

          {view === "history" ? (
            <div className="chat-widget-history" role="list" aria-label="Past conversations">
              {historyLoading || sessionLoading ? (
                <div className="chat-widget-empty">
                  <div className="chat-widget-typing" aria-hidden="true"><span /><span /><span /></div>
                </div>
              ) : sessions.length === 0 ? (
                <div className="chat-widget-empty">
                  <p>No past conversations yet.</p>
                </div>
              ) : (
                sessions.map((s) => (
                  <button
                    key={s.sessionId}
                    className={`chat-history-item${s.sessionId === sessionId ? " chat-history-item--active" : ""}`}
                    role="listitem"
                    onClick={() => void loadSession(s.sessionId)}
                  >
                    <div className="chat-history-item__meta">
                      <span className="chat-history-item__time">{formatRelativeTime(s.createdAt)}</span>
                      <span className="chat-history-item__count">{s.messageCount} msg{s.messageCount !== 1 ? "s" : ""}</span>
                    </div>
                    <p className="chat-history-item__preview">
                      {s.lastMessage ?? "No messages yet"}
                    </p>
                  </button>
                ))
              )}
            </div>
          ) : (
            <>
              <div className="chat-widget-messages" role="log" aria-live="polite" aria-label="Conversation">
                {messages.length === 0 && !loading && (
                  <div className="chat-widget-empty">
                    <p>Ask anything about your sales or hiring data.</p>
                    <div className="chat-widget-suggestions">
                      {SUGGESTED_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          className="chat-widget-suggestion"
                          onClick={() => void sendMessage(prompt)}
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m, i) => (
                  <div key={i} className={`chat-widget-message chat-widget-message--${m.role}`}>
                    <div className="chat-widget-bubble-content">{m.content}</div>
                  </div>
                ))}

                {loading && (
                  <div className="chat-widget-message chat-widget-message--assistant" aria-label="Assistant is typing">
                    <div className="chat-widget-typing" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                )}

                {error && (
                  <div className="chat-widget-error" role="alert">
                    {error}
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              <div className="chat-widget-footer">
                <textarea
                  ref={inputRef}
                  className="chat-widget-input"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask about your data… (Enter to send)"
                  rows={1}
                  maxLength={2000}
                  disabled={loading}
                  aria-label="Message input"
                />
                <button
                  className="chat-widget-send"
                  onClick={() => void sendMessage(input)}
                  disabled={loading || !input.trim()}
                  aria-label="Send message"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </svg>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
