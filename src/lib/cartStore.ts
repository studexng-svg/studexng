import { create } from "zustand";

export type CartAddon = { id: number; name: string; price_delta: number; quantity: number };

export type CartItem = {
  id: number;       // listing_id
  title: string;
  price: number;           // effective (deal-adjusted) price
  original_price?: number; // original listing price (set when a deal is active)
  deal_discount_percent?: number;
  img: string;
  quantity: number;
  category?: string;
  size?: string;
  vendor?: string;
  // Phase 2 — Food Commerce Engine integration. Populated by fetchCart for
  // every row the backend returns; absent for a guest-cart row (guests
  // can't add menu items with add-ons — that requires login, same as
  // checkout already does). A listing can now have more than one cart line
  // (different add-on selections) sharing the same `id` (listing_id) —
  // `cartItemId` (the actual CartItem row id) is what disambiguates them
  // for update/remove.
  cartItemId?: number;
  vendorId?: number;
  vendorUsername?: string;
  addonSignature?: string;
  selectedAddons?: CartAddon[];
  usesMenuCheckout?: boolean;
};

type CartStore = {
  cart: CartItem[];
  addToCart: (item: Omit<CartItem, "quantity">) => void;
  removeFromCart: (id: number) => void;
  updateQuantity: (id: number, quantity: number) => void;
  clearCart: () => void;
  fetchCart: () => Promise<void>;
  loadCartForUser: (userId: number | null) => void;
  // Menu items with add-on selections (Phase 2) — requires login; always
  // round-trips through the backend (which computes addon_signature and
  // re-validates group rules) rather than replicating that logic in JS.
  // Each selection carries its own quantity (e.g. 2x Chicken).
  addToCartWithAddons: (listingId: number, quantity: number, addonSelections: { id: number; quantity: number }[]) => Promise<void>;
  // Per-line (by CartItem id) actions — the only correct way to target one
  // line once a listing can have several add-on-distinct lines.
  updateCartLineQuantity: (cartItemId: number, quantity: number) => Promise<void>;
  removeCartLine: (cartItemId: number) => Promise<void>;
};

// Dynamic require avoids circular-module issues (api → authStore ↔ cartStore)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const cartApi = (): typeof import("@/lib/api").api["cart"] => require("@/lib/api").api.cart;

const userIsLoggedIn = (): boolean => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@/lib/authStore").useAuth.getState().isLoggedIn === true;
  } catch {
    return false;
  }
};

function saveGuestCart(cart: CartItem[]) {
  try {
    localStorage.setItem("studex-cart-guest", JSON.stringify(cart));
  } catch {}
}

function loadGuestCart(): CartItem[] {
  try {
    const raw = localStorage.getItem("studex-cart-guest");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    // Support both old Zustand persist shape and new flat array
    return Array.isArray(parsed) ? parsed : (parsed?.state?.cart ?? []);
  } catch {
    return [];
  }
}

export type RawCartRow = {
  id: number;
  listing_id: number;
  title: string;
  price: string | number;
  effective_price?: string | number;
  // Menu lines with a store discount: undiscounted unit price incl. add-ons
  // (cart.serializers.get_original_price). `price` excludes add-ons there.
  original_price?: string | number | null;
  deal_discount_percent?: number;
  img: string;
  quantity: number;
  vendor_id?: number;
  vendor_username?: string;
  addon_signature?: string;
  selected_addons?: Array<{ id: number; name: string; price_delta: string | number; quantity?: number }>;
  uses_menu_checkout?: boolean;
};

// Single source of truth for turning a GET /api/cart/ row into a CartItem —
// used by both fetchCart() below and LayoutClient's CartWishlistSync so the
// two never drift out of sync on which fields (cartItemId, selectedAddons,
// vendorId, ...) they populate. A previous divergence here dropped those
// fields on every background refetch, which collapsed distinct add-on cart
// lines for the same listing into one (they share `id` but not `cartItemId`,
// and the cart page keys rows by `cartItemId ?? id`).
export function mapCartRow(item: RawCartRow): CartItem {
  const originalPrice = parseFloat(String(item.original_price ?? item.price));
  const effectivePrice = item.effective_price != null
    ? parseFloat(String(item.effective_price))
    : originalPrice;
  const hasDeal = effectivePrice < originalPrice;
  return {
    id: item.listing_id,
    title: item.title,
    price: effectivePrice,
    ...(hasDeal ? { original_price: originalPrice } : {}),
    deal_discount_percent: item.deal_discount_percent ?? 0,
    img: item.img || "",
    quantity: item.quantity,
    cartItemId: item.id,
    vendorId: item.vendor_id,
    vendorUsername: item.vendor_username,
    addonSignature: item.addon_signature || "",
    selectedAddons: (item.selected_addons || []).map(a => ({
      id: a.id, name: a.name, price_delta: parseFloat(String(a.price_delta)), quantity: a.quantity ?? 1,
    })),
    usesMenuCheckout: !!item.uses_menu_checkout,
  };
}

export const useCart = create<CartStore>()((set, get) => ({
  cart: [],

  addToCart: (item) => {
    // Optimistic update — instant UI, syncs to backend in background
    set((state) => {
      const existing = state.cart.find((i) => i.id === item.id);
      if (existing) {
        return {
          cart: state.cart.map((i) =>
            i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i
          ),
        };
      }
      return { cart: [...state.cart, { ...item, quantity: 1 }] };
    });

    if (userIsLoggedIn()) {
      cartApi().add({ listing_id: item.id, quantity: 1 }).catch(() => {});
    } else {
      saveGuestCart(get().cart);
    }
  },

  removeFromCart: (id) => {
    set((state) => ({ cart: state.cart.filter((i) => i.id !== id) }));

    if (userIsLoggedIn()) {
      cartApi().remove(id).catch(() => {});
    } else {
      saveGuestCart(get().cart);
    }
  },

  updateQuantity: (id, quantity) => {
    const qty = Math.max(1, quantity);
    set((state) => ({
      cart: state.cart.map((i) => (i.id === id ? { ...i, quantity: qty } : i)),
    }));

    if (userIsLoggedIn()) {
      cartApi().update(id, { quantity: qty }).catch(() => {});
    } else {
      saveGuestCart(get().cart);
    }
  },

  clearCart: () => {
    set({ cart: [] });

    if (userIsLoggedIn()) {
      cartApi().clear().catch(() => {});
    } else {
      saveGuestCart([]);
    }
  },

  fetchCart: async () => {
    try {
      const res = await cartApi().get();
      if (!res.ok) return;
      const data: RawCartRow[] = await res.json();
      set({ cart: data.map(mapCartRow) });
    } catch {}
  },

  addToCartWithAddons: async (listingId, quantity, addonSelections) => {
    const res = await cartApi().add({
      listing_id: listingId,
      quantity,
      addon_ids: addonSelections.map(a => a.id),
      addon_quantities: Object.fromEntries(addonSelections.map(a => [a.id, a.quantity])),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Could not add to cart.");
    }
    await get().fetchCart();
  },

  updateCartLineQuantity: async (cartItemId, quantity) => {
    const qty = Math.max(1, quantity);
    set((state) => ({
      cart: state.cart.map((i) => (i.cartItemId === cartItemId ? { ...i, quantity: qty } : i)),
    }));
    const res = await cartApi().updateItem(cartItemId, { quantity: qty });
    if (!res.ok) await get().fetchCart(); // resync on failure — optimistic update may be wrong
  },

  removeCartLine: async (cartItemId) => {
    set((state) => ({ cart: state.cart.filter((i) => i.cartItemId !== cartItemId) }));
    const res = await cartApi().removeItem(cartItemId);
    if (!res.ok) await get().fetchCart();
  },

  loadCartForUser: (userId) => {
    if (userId !== null) {
      // Logged in: backend is the source of truth
      get().fetchCart();
    } else {
      // Logged out: load guest cart from localStorage
      set({ cart: loadGuestCart() });
    }
  },
}));

export const useCartStore = useCart;
