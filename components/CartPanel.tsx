"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "./api";
import { CartView, formatRupees, OrderPreviewView } from "./types";

type Props = {
  refreshKey: number;
  onPreview: (preview: OrderPreviewView) => void;
};

export default function CartPanel({ refreshKey, onPreview }: Props) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [error, setError] = useState("");
  const [busyDish, setBusyDish] = useState("");
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<CartView>("/api/cart")
      .then(current => {
        if (!active) return;
        setCart(current);
        setError("");
      })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load cart");
      });
    return () => { active = false; };
  }, [refreshKey]);

  async function changeQuantity(dishId: string, quantity: number) {
    setBusyDish(dishId);
    setError("");
    try {
      const next = await apiRequest<CartView>("/api/cart", {
        method: "PATCH",
        body: JSON.stringify({ dishId, quantity }),
      });
      setCart(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update cart");
    } finally {
      setBusyDish("");
    }
  }

  async function removeItem(dishId: string) {
    setBusyDish(dishId);
    setError("");
    try {
      const next = await apiRequest<CartView>("/api/cart", {
        method: "DELETE",
        body: JSON.stringify({ dishId }),
      });
      setCart(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove item");
    } finally {
      setBusyDish("");
    }
  }

  async function createPreview() {
    setPreviewing(true);
    setError("");
    try {
      const preview = await apiRequest<OrderPreviewView>("/api/order/preview", {
        method: "POST",
        body: JSON.stringify({}),
      });
      onPreview(preview);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create order preview");
    } finally {
      setPreviewing(false);
    }
  }

  return (
    <aside className="cart-panel" aria-labelledby="cart-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Ready when you are</p>
          <h2 id="cart-title">Your cart</h2>
        </div>
        <span className="cart-count">{cart?.items.length ?? 0}</span>
      </div>
      {error && <p className="form-error compact-error" role="alert">{error}</p>}
      {!cart ? (
        <p className="muted" role="status">Loading your cart…</p>
      ) : cart.items.length === 0 ? (
        <p className="empty-note">Your cart is waiting for something delicious.</p>
      ) : (
        <div className="cart-groups">
          {Object.entries(cart.groups).map(([restaurantId, items]) => (
            <section className="cart-group" key={restaurantId}>
              <h3>{items[0]?.restaurantName}</h3>
              {items.map(item => (
                <article className="cart-line" key={item.dishId}>
                  <div className="cart-line-main">
                    <strong>{item.name}</strong>
                    <span className="muted">{formatRupees(item.price)} each</span>
                    {!item.available && <span className="availability-note">No longer available for this profile</span>}
                  </div>
                  <div className="quantity-controls" aria-label={`${item.name} quantity`}>
                    <button type="button" aria-label={`Decrease ${item.name}`} disabled={busyDish === item.dishId || item.quantity <= 1} onClick={() => changeQuantity(item.dishId, item.quantity - 1)}>−</button>
                    <span>{item.quantity}</span>
                    <button type="button" aria-label={`Increase ${item.name}`} disabled={busyDish === item.dishId || item.quantity >= 100} onClick={() => changeQuantity(item.dishId, item.quantity + 1)}>+</button>
                    <button className="remove-button" type="button" disabled={busyDish === item.dishId} onClick={() => removeItem(item.dishId)}>Remove</button>
                  </div>
                </article>
              ))}
            </section>
          ))}
        </div>
      )}
      <div className="cart-total">
        <span>Total</span>
        <strong>{formatRupees(cart?.total ?? 0)}</strong>
      </div>
      <button className="button button-full" type="button" disabled={!cart?.items.length || cart.items.some(item => !item.available) || previewing} onClick={createPreview}>
        {previewing ? "Preparing preview…" : "Review order"}
      </button>
      <p className="field-note">Prices and availability are checked again at checkout.</p>
    </aside>
  );
}
