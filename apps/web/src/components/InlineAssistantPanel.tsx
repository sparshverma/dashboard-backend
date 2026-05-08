"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE, fetchWithAuth } from "../lib/auth";

type Message = {
  role: "user" | "assistant";
  content: string;
};

const SUGGESTED_PROMPTS = [
  "What were my top products last month?",
  "Show me the hiring funnel summary",
  "Which sales channel performs best?",
  "What is the total revenue this year?",
];

const SESSION_KEY = "assistant-inline-session-id";

function getOrCreateSessionId(): string {
  if (typeof window === "undefined") return "";
  const stored = localStorage.getItem(SESSION_KEY);
  if (stored) return stored;
  const id = crypto.randomUUID();
  localStorage.setItem(SESSION_KEY, id);
  return id;
}

export function InlineAssistantPanel() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setSessionId(getOrCreateSessionId());
  }, []);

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
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new Error(body?.message ?? `Request failed (${res.status})`);
        }

        const data = (await res.json()) as { reply: string };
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
  };

  return (
    <section className="inline-assistant" aria-label="Data Assistant">
      <div className="inline-assistant__header">
        <span className="inline-assistant__title">
          <span className="chat-widget-title-dot" aria-hidden="true" />
          Data Assistant
        </span>
        <button
          className="chat-widget-icon-btn"
          onClick={handleNewSession}
          title="New conversation"
          aria-label="Start new conversation"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="1 4 1 10 7 10" />
            <path d="M3.51 15a9 9 0 1 0 .49-3.01" />
          </svg>
        </button>
      </div>

      <div className="inline-assistant__messages" role="log" aria-live="polite" aria-label="Conversation">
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

      <div className="inline-assistant__footer">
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
    </section>
  );
}
