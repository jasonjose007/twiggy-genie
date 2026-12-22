"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import CartPanel from "@/components/CartPanel";
import { apiRequest } from "@/components/api";
import OrderPreview from "@/components/OrderPreview";
import { formatRupees, OrderPreviewView, OrderView } from "@/components/types";

type Message = { role: "user" | "assistant"; content: string };
type ChatResponse = {
  reply: string;
  data: unknown;
  toolCalls: string[];
  messages: Message[];
  mode: "deterministic" | "groq";
};
type SearchMatch = {
  dishId: string;
  name: string;
  restaurant: string;
  cuisine: string;
  price: number;
  etaMinutes: number | null;
};

function isSearchMatchArray(value: unknown): value is SearchMatch[] {
  return Array.isArray(value) && value.every(item =>
    typeof item === "object" && item !== null
    && "dishId" in item && typeof item.dishId === "string"
    && "name" in item && typeof item.name === "string"
    && "restaurant" in item && typeof item.restaurant === "string"
    && "cuisine" in item && typeof item.cuisine === "string"
    && "price" in item && typeof item.price === "number"
    && "etaMinutes" in item && (typeof item.etaMinutes === "number" || item.etaMinutes === null));
}

export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hi! Tell me what you are in the mood for. I use your saved profile to filter the catalog, and you approve every order separately." },
  ]);
  const [draft, setDraft] = useState("");
  const [modelAvailable, setModelAvailable] = useState(false);
  const [allowModel, setAllowModel] = useState(false);
  const [mode, setMode] = useState<ChatResponse["mode"]>("deterministic");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sessionRequired, setSessionRequired] = useState(false);
  const [lastData, setLastData] = useState<unknown>(null);
  const [toolCalls, setToolCalls] = useState<string[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [preview, setPreview] = useState<OrderPreviewView | null>(null);
  const [placedOrder, setPlacedOrder] = useState<OrderView | null>(null);

  useEffect(() => {
    apiRequest<{ messages: Message[]; modelAvailable: boolean }>("/api/chat")
      .then(result => {
        if (result.messages.length) setMessages(result.messages);
        setModelAvailable(result.modelAvailable);
      })
      .catch(reason => {
        const message = reason instanceof Error ? reason.message : "Could not load conversation";
        setError(message);
        setSessionRequired(message === "Authentication required");
      });
  }, []);

  async function sendMessage(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError("");
    setDraft("");
    try {
      const result = await apiRequest<ChatResponse>("/api/chat", {
        method: "POST",
        body: JSON.stringify({ message, allowModel }),
      });
      setMessages(result.messages);
      setMode(result.mode);
      setLastData(result.data);
      setToolCalls(result.toolCalls);
      setRefreshKey(value => value + 1);
      setPlacedOrder(null);
      if (result.toolCalls.includes("preview_order") && result.data) {
        setPreview(result.data as OrderPreviewView);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The message could not be sent");
      setSessionRequired(reason instanceof Error && reason.message === "Authentication required");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  const matches = isSearchMatchArray(lastData) ? lastData : [];

  return (
    <div className="content-width page-section chat-page">
      <div className="page-heading chat-heading">
        <div>
          <p className="eyebrow">Your ordering companion</p>
          <h1>What sounds good?</h1>
          <p className="muted">Search menus, build a cart, and review an exact total before checkout.</p>
        </div>
        <span className="mode-pill">{mode === "groq" ? "AI-assisted search" : "Deterministic demo"}</span>
      </div>
      <p className="demo-notice">{modelAvailable ? "Optional free Groq AI interprets synthetic food requests. Saved profiles and approval stay on our server. Do not enter personal details." : "AI provider unavailable; deterministic search is active."} No chat message alone can approve or place an order.</p>
      {modelAvailable && <label className="demo-notice"><input type="checkbox" checked={allowModel} onChange={e => setAllowModel(e.target.checked)} disabled={busy} /> Use Groq AI for my synthetic food search (my search text is sent to Groq).</label>}

      {sessionRequired ? (
        <section className="form-card sign-in-prompt">
          <h2>Sign in to continue</h2>
          <p className="muted">Your cart and preferences are available only to your account.</p>
          <Link className="button" href="/login">Sign in</Link>
        </section>
      ) : (
        <div className="ordering-layout">
          <section className="chat-card" aria-label="Ordering conversation">
            <div className="chat-toolbar">
              <span><span className="status-dot" /> Profile-aware catalog</span>
              <div className="quick-actions">
                <button type="button" onClick={() => void sendMessage("cart")} disabled={busy}>View cart</button>
                <button type="button" onClick={() => void sendMessage("preview")} disabled={busy}>Review order</button>
              </div>
            </div>
            <div className="conversation" aria-live="polite">
              {messages.map((message, index) => (
                <article className={`chat-message ${message.role}`} key={`${index}-${message.role}`}>
                  <span className="message-label">{message.role === "user" ? "You" : "Genie"}</span>
                  <p>{message.content}</p>
                </article>
              ))}
              {busy && <p className="typing-indicator" role="status">Genie is checking the catalog…</p>}
            </div>
            {toolCalls.length > 0 && (
              <p className="tool-trace"><span>Checked:</span> {toolCalls.join(" · ")}</p>
            )}
            {matches.length > 0 && (
              <div className="search-results" aria-label="Matching dishes">
                {matches.map(match => (
                  <article className="search-result" key={match.dishId}>
                    <div className="result-copy">
                      <h3>{match.name}</h3>
                      <p>{match.restaurant} <span>·</span> {match.cuisine}</p>
                      <span className="result-meta">{formatRupees(match.price)} · {match.etaMinutes === null ? "ETA unavailable" : `about ${match.etaMinutes} min`}</span>
                    </div>
                    <button className="button button-small" type="button" disabled={busy} onClick={() => void sendMessage(`add ${match.dishId}`)}>Add</button>
                  </article>
                ))}
              </div>
            )}
            {error && <p className="form-error chat-error" role="alert">{error}</p>}
            <div className="suggestion-row" aria-label="Suggested messages">
              <button type="button" onClick={() => void sendMessage("South Indian dosa")} disabled={busy}>South Indian dosa</button>
              <button type="button" onClick={() => void sendMessage("something spicy")} disabled={busy}>Something spicy</button>
              <button type="button" onClick={() => void sendMessage("menu R001")} disabled={busy}>See a menu</button>
            </div>
            <form className="chat-composer" onSubmit={submit}>
              <label className="visually-hidden" htmlFor="chat-message">Message Twiggy Genie</label>
              <input id="chat-message" value={draft} onChange={event => setDraft(event.target.value)} maxLength={1000} placeholder="Try “Mysore dosa” or “add D0001”" disabled={busy} />
              <button className="button" type="submit" disabled={busy || !draft.trim()}>Send</button>
            </form>
          </section>

          <CartPanel refreshKey={refreshKey} onPreview={setPreview} />
        </div>
      )}

      {preview && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="preview-title">
            <OrderPreview
              preview={preview}
              onClose={() => setPreview(null)}
              onPlaced={order => {
                setPlacedOrder(order);
                setPreview(null);
                setRefreshKey(value => value + 1);
              }}
            />
          </div>
        </div>
      )}
      {placedOrder && (
        <div className="order-toast" role="status">
          Simulated order placed · {formatRupees(placedOrder.total)} · <Link href="/orders">Track it</Link>
        </div>
      )}
    </div>
  );
}
