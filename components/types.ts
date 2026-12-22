export type CartLineView = {
  dishId: string;
  restaurantId: string;
  quantity: number;
  price: number;
  name: string;
  restaurantName: string;
  cuisine: string;
  prepMinutes: number;
  distanceKm: number | null;
  etaMinutes: number | null;
  available: boolean;
};

export type CartView = {
  version: number;
  items: CartLineView[];
  groups: Record<string, CartLineView[]>;
  total: number;
};

export type OrderPreviewView = {
  confirmationId: string;
  expiresAt: string;
  total: number;
  budget: number;
  requiresSecondConfirmation: boolean;
  restaurants: Array<{
    restaurantId: string;
    restaurant: string;
    cuisine: string;
    etaMinutes: number | null;
    subtotal: number;
    items: Array<{
      dishId: string;
      name: string;
      quantity: number;
      price: number;
      etaMinutes: number | null;
    }>;
  }>;
  warnings: string[];
};

export type OrderView = {
  id: string;
  status: string;
  total: number;
  createdAt: string;
  updatedAt: string;
  simulated: true;
  suborders: Array<{
    id: string;
    restaurantId: string;
    restaurant: string;
    status: string;
    etaMinutes: number;
    items: Array<{ dishId: string; name: string; price: number; quantity: number }>;
  }>;
};

export const formatRupees = (amount: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
