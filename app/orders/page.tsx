"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiRequest } from "@/components/api";
import { formatRupees, OrderView } from "@/components/types";

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyOrder, setBusyOrder] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<{ orders: OrderView[] }>("/api/orders")
      .then(result => {
        if (!active) return;
        setOrders(result.orders);
        setError("");
      })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load orders");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function cancelOrder(orderId: string) {
    setBusyOrder(orderId);
    setError("");
    try {
      const order = await apiRequest<OrderView>(`/api/order/${orderId}`, { method: "POST" });
      setOrders(current => current.map(item => item.id === order.id ? order : item));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not cancel order");
    } finally {
      setBusyOrder("");
    }
  }

  return (
    <div className="content-width page-section">
      <div className="page-heading">
        <p className="eyebrow">Your orders</p>
        <h1>From cart to doorstep</h1>
        <p className="muted">Every order here is simulated. Statuses progress over time and are saved per restaurant.</p>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading ? (
        <p className="muted" role="status">Loading your orders…</p>
      ) : orders.length === 0 ? (
        <section className="empty-state">
          <span className="empty-icon" aria-hidden="true">⌁</span>
          <h2>No orders yet</h2>
          <p className="muted">Find something you love and your simulated orders will appear here.</p>
          <Link className="button" href="/chat">Explore the menu</Link>
        </section>
      ) : (
        <div className="order-list">
          {orders.map(order => (
            <article className="order-card" key={order.id}>
              <div className="order-card-heading">
                <div>
                  <p className="eyebrow">Placed {new Date(order.createdAt).toLocaleString()}</p>
                  <h2>Order <span className="order-id">#{order.id.slice(0, 8).toUpperCase()}</span></h2>
                </div>
                <div className="order-card-total">
                  <span className={`status-badge status-${order.status.toLowerCase()}`}>{order.status.replaceAll("_", " ")}</span>
                  <strong>{formatRupees(order.total)}</strong>
                </div>
              </div>
              <div className="suborder-grid">
                {order.suborders.map(suborder => (
                  <section className="suborder-card" key={suborder.id}>
                    <div className="suborder-heading">
                      <h3>{suborder.restaurant}</h3>
                      <span className={`status-badge status-${suborder.status.toLowerCase()}`}>{suborder.status.replaceAll("_", " ")}</span>
                    </div>
                    <ul>
                      {suborder.items.map(item => (
                        <li key={`${item.dishId}-${item.name}`}>
                          <span>{item.quantity} × {item.name}</span>
                          <span>{formatRupees(item.price * item.quantity)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="field-note">Estimated delivery: {suborder.etaMinutes} min</p>
                  </section>
                ))}
              </div>
              {["PLACED", "ACCEPTED"].includes(order.status) && (
                <button className="button button-outline cancel-button" type="button" disabled={busyOrder === order.id} onClick={() => void cancelOrder(order.id)}>
                  {busyOrder === order.id ? "Cancelling…" : "Cancel simulated order"}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
