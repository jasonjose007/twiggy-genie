"use client";

import { useState } from "react";
import { apiRequest } from "./api";
import { formatRupees, OrderPreviewView, OrderView } from "./types";

type Props = {
  preview: OrderPreviewView;
  onClose: () => void;
  onPlaced: (order: OrderView) => void;
};

type ApprovalResult = {
  readyToPlace: boolean;
  secondApproved: boolean;
};

export default function OrderPreview({ preview, onClose, onPlaced }: Props) {
  const [approved, setApproved] = useState(false);
  const [secondApproved, setSecondApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function approve(secondApproval: boolean) {
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<ApprovalResult>("/api/order/confirm", {
        method: "POST",
        body: JSON.stringify({ confirmationId: preview.confirmationId, secondApproval }),
      });
      setApproved(true);
      setSecondApproved(result.secondApproved);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not confirm this preview");
    } finally {
      setBusy(false);
    }
  }

  async function placeOrder() {
    setBusy(true);
    setError("");
    try {
      const order = await apiRequest<OrderView>("/api/order/place", {
        method: "POST",
        body: JSON.stringify({ confirmationId: preview.confirmationId }),
      });
      onPlaced(order);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not place simulated order");
    } finally {
      setBusy(false);
    }
  }

  const readyToPlace = approved && (!preview.requiresSecondConfirmation || secondApproved);
  const expiresAt = new Date(preview.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  return (
    <section className="preview-card" aria-labelledby="preview-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Please review carefully</p>
          <h2 id="preview-title">Order preview</h2>
        </div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Close order preview">×</button>
      </div>
      <p className="preview-expiry">This preview expires at {expiresAt}.</p>
      {preview.restaurants.map(group => (
        <section className="preview-restaurant" key={group.restaurantId}>
          <div className="preview-restaurant-heading">
            <div><h3>{group.restaurant}</h3><span className="muted">{group.cuisine}</span></div>
            <strong>{formatRupees(group.subtotal)}</strong>
          </div>
          <ul>
            {group.items.map(item => (
              <li key={item.dishId}>
                <span>{item.quantity} × {item.name}</span>
                <span>{formatRupees(item.price * item.quantity)}</span>
              </li>
            ))}
          </ul>
          <p className="field-note">Estimated delivery: {group.etaMinutes ?? "Unavailable"} min</p>
        </section>
      ))}
      <div className="preview-total"><span>Exact total</span><strong>{formatRupees(preview.total)}</strong></div>
      {preview.warnings.map(warning => <p className="preview-warning" key={warning}>{warning}</p>)}
      {preview.requiresSecondConfirmation && (
        <p className="preview-warning strong-warning">This is over ₹2,000 and needs a separate second approval.</p>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="preview-actions">
        {!approved && (
          <button className="button button-full" type="button" disabled={busy} onClick={() => approve(false)}>
            {busy ? "Saving approval…" : `Approve this preview · ${formatRupees(preview.total)}`}
          </button>
        )}
        {approved && preview.requiresSecondConfirmation && !secondApproved && (
          <button className="button button-full button-caution" type="button" disabled={busy} onClick={() => approve(true)}>
            {busy ? "Saving second approval…" : "Give separate second approval"}
          </button>
        )}
        {readyToPlace && (
          <button className="button button-full" type="button" disabled={busy} onClick={placeOrder}>
            {busy ? "Placing simulated order…" : "Place simulated order"}
          </button>
        )}
        <button className="button button-outline button-full" type="button" onClick={onClose} disabled={busy}>
          Keep shopping
        </button>
      </div>
      <p className="field-note">Approval and placement are separate actions. No real order will be sent.</p>
    </section>
  );
}
