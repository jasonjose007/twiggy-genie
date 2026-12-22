export type CartItem = {
  dishId: string;
  restaurantId: string;
  quantity: number;
  price: number;
};

export function cartTotal(items: CartItem[]): number {
  let total = 0;

  for (const item of items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
      throw new RangeError("quantity must be a positive safe integer");
    }
    if (!Number.isSafeInteger(item.price) || item.price < 0) {
      throw new RangeError("price must be a non-negative whole number of rupees");
    }

    const lineTotal = item.quantity * item.price;
    if (!Number.isSafeInteger(lineTotal) || !Number.isSafeInteger(total + lineTotal)) {
      throw new RangeError("cart total exceeds the safe integer range");
    }

    total += lineTotal;
  }

  return total;
}

export function groupByRestaurant<T extends CartItem>(
  items: T[],
): Record<string, T[]> {
  const groups: Record<string, T[]> = {};

  for (const item of items) {
    if (!Object.prototype.hasOwnProperty.call(groups, item.restaurantId)) {
      Object.defineProperty(groups, item.restaurantId, {
        value: [],
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }

    groups[item.restaurantId].push(item);
  }

  return groups;
}