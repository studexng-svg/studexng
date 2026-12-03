"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/authStore";
import { api } from "@/lib/api";
import { TEAL, toArray } from "@/lib/tokens";
import { compressImage } from "@/lib/utils";
import { HEADING_FONT, LoadingSpinner, EmptyState, AvailabilityBadge, ListingThumb } from "../_shared";
import { Plus, Pencil, Trash2, X, ChefHat, Tag, ImagePlus, Link2, BookOpen } from "lucide-react";

interface MenuCategory { id: number; name: string; display_order: number; is_active: boolean; }
interface Addon { id: number; group: number; name: string; price_delta: string; is_available: boolean; display_order: number; }

// A vendor-level, reusable add-on template — not tied to any one dish.
// `linked_menu_item_ids` is which dishes currently use it, so the library
// view can warn before a delete that would affect more than one.
interface AddonGroup {
  id: number; name: string; is_required: boolean; min_selections: number; max_selections: number;
  display_order: number; addons: Addon[]; linked_menu_item_ids: number[];
}

// One dish's link to a library AddonGroup. is_required/min_selections/
// max_selections here are the *effective* rule for this dish (the
// override if set, else the group's own default) — what buyers actually
// see and what checkout enforces.
interface MenuItemAddonGroupLink {
  id: number; menu_item: number; addon_group: number; name: string; display_order: number;
  is_required_override: boolean | null; min_selections_override: number | null; max_selections_override: number | null;
  is_required: boolean; min_selections: number; max_selections: number; addons: Addon[];
}

interface MenuItem {
  id: number; listing: number; listing_title: string; listing_price: string; listing_is_available: boolean;
  menu_category: number | null; prep_time_minutes: number | null; allergens: string[]; ingredients: string;
  is_seasonal: boolean; is_hidden: boolean; is_archived: boolean;
  availability_window_start: string | null; availability_window_end: string | null;
  addon_groups: MenuItemAddonGroupLink[];
}
interface Listing { id: number; title: string; price: string; payout_amount?: string | null; is_available: boolean; image?: string | null; discount_percent?: number | null; }

const emptyItemForm = { title: "", description: "", price: "", image: null as File | null, imagePreview: null as string | null };
const emptyCategoryForm = { name: "", display_order: 0, is_active: true };
const emptyItemDetailsForm = {
  price: "", discount: "",
  menu_category: "" as number | "", prep_time_minutes: "", allergens: "", ingredients: "",
  is_seasonal: false, availability_window_start: "", availability_window_end: "",
};
const emptyLibraryGroupForm = { name: "", is_required: false, min_selections: 0, max_selections: 1, display_order: 0 };
const emptyAddonForm = { name: "", price_delta: "0", is_available: true, display_order: 0 };
const emptyOverrideForm = { is_required_override: "" as "" | "true" | "false", min_selections_override: "", max_selections_override: "" };

export default function VendorMenuPage() {
  const { user } = useAuth();
  const catalogLabel = user?.catalog_label || "Menu";
  const catalogItemLabel = user?.catalog_item_label || "Item";
  const [loading, setLoading] = useState(true);
  const [notEnabled, setNotEnabled] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [groups, setGroups] = useState<AddonGroup[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [foodCategorySlug, setFoodCategorySlug] = useState<string | null>(null);

  const [showItemForm, setShowItemForm] = useState(false);
  const [itemForm, setItemForm] = useState(emptyItemForm);

  const [showCatModal, setShowCatModal] = useState(false);
  const [catForm, setCatForm] = useState(emptyCategoryForm);
  const [editingCat, setEditingCat] = useState<MenuCategory | null>(null);

  const [detailsModal, setDetailsModal] = useState<MenuItem | null>(null);
  const [detailsForm, setDetailsForm] = useState(emptyItemDetailsForm);

  // Library group modal — doubles as "create a brand-new group" (Library
  // section, linkToMenuItemId null) and "create + immediately link to this
  // dish" (per-dish "New Group" button, linkToMenuItemId set).
  const [groupModal, setGroupModal] = useState<{ editing: AddonGroup | null; linkToMenuItemId: number | null } | null>(null);
  const [groupForm, setGroupForm] = useState(emptyLibraryGroupForm);

  const [addonModal, setAddonModal] = useState<{ groupId: number; editing: Addon | null } | null>(null);
  const [addonForm, setAddonForm] = useState(emptyAddonForm);

  const [overrideModal, setOverrideModal] = useState<MenuItemAddonGroupLink | null>(null);
  const [overrideForm, setOverrideForm] = useState(emptyOverrideForm);

  const [expanded, setExpanded] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(""), 2200); };

  const loadAll = async () => {
    try {
      const [catRes, groupRes, itemRes, listRes, marketplaceCatRes] = await Promise.all([
        api.services.menuCategories(),
        api.services.addonGroups(),
        api.services.menuItems(),
        api.services.listingsAuth({ vendor_username: user?.username || "", page_size: "500" }),
        api.services.categoriesAuth(), // authenticated — resolves the vendor's own campus, not a default
      ]);
      if (catRes.status === 403 || itemRes.status === 403) { setNotEnabled(true); return; }
      setCategories(toArray(await catRes.json()));
      setGroups(toArray(await groupRes.json()));
      setMenuItems(toArray(await itemRes.json()));
      setListings(toArray(await listRes.json()));
      const marketplaceCats = toArray(await marketplaceCatRes.json());
      // Categories are returned alphabetically by title (services.models.
      // Category.Meta.ordering) — falling back to marketplaceCats[0] here
      // used to silently mis-file a new menu item under whichever category
      // happened to sort first (e.g. "Beauty & Makeup") on a campus where
      // no exact "Food" match was found, instead of surfacing the "No
      // category available" error below. Matching is now substring-based
      // (catches "Food & Drinks"-style titles too) with no unsafe fallback.
      const food = marketplaceCats.find((c: any) =>
        (c.slug || "").toLowerCase().includes("food") || (c.title || "").toLowerCase().includes("food")
      );
      setFoodCategorySlug(food?.slug || null);
    } catch {
      setError(`Could not load your ${catalogLabel.toLowerCase()}. Please refresh.`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (user?.username) loadAll(); }, [user?.username]);

  // ── Add Menu Item — creates the Listing and its MenuItem together in one step ──
  const pickItemImage = async (file?: File) => {
    if (!file) return;
    const compressed = await compressImage(file);
    setItemForm(f => ({ ...f, image: compressed, imagePreview: URL.createObjectURL(compressed) }));
  };

  const saveItem = async () => {
    if (!itemForm.title.trim() || !itemForm.price) { setError("Name and price are required."); return; }
    if (!itemForm.image) { setError("A photo is required."); return; }
    if (!foodCategorySlug) { setError("No category available — please contact support."); return; }
    setSaving(true); setError("");
    try {
      const fd = new FormData();
      fd.append("title", itemForm.title.trim());
      fd.append("description", itemForm.description.trim() || itemForm.title.trim());
      fd.append("payout_amount", itemForm.price);
      fd.append("category", foodCategorySlug);
      fd.append("listing_type", "product");
      fd.append("track_inventory", "false");
      fd.append("stock_quantity", "0");
      fd.append("discount_percent", "0");
      if (itemForm.image) fd.append("image", itemForm.image);

      const listingRes = await api.services.createListing(fd);
      if (!listingRes.ok) {
        const d = await listingRes.json().catch(() => ({}));
        setError(Object.values(d)[0]?.toString() || `Could not create ${catalogItemLabel.toLowerCase()}.`);
        return;
      }
      // The backend attaches the menu record automatically for a menu-ordering
      // vendor the instant the listing is created — no separate call needed.

      setShowItemForm(false);
      setItemForm(emptyItemForm);
      flash("Menu item added! Add its customizations below.");
      await loadAll();
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  };

  // ── Item details (price, category, prep time, allergens, etc.) ───────────
  const openDetails = (item: MenuItem) => {
    const listing = listings.find(l => l.id === item.listing);
    setDetailsForm({
      price: (listing?.payout_amount ?? listing?.price ?? item.listing_price ?? "").toString(),
      discount: listing?.discount_percent ? String(listing.discount_percent) : "",
      menu_category: item.menu_category ?? "",
      prep_time_minutes: item.prep_time_minutes?.toString() ?? "",
      allergens: (item.allergens || []).join(", "),
      ingredients: item.ingredients || "",
      is_seasonal: item.is_seasonal,
      availability_window_start: item.availability_window_start || "",
      availability_window_end: item.availability_window_end || "",
    });
    setDetailsModal(item);
  };

  const saveDetails = async () => {
    if (!detailsModal) return;
    if (!detailsForm.price || Number(detailsForm.price) <= 0) { setError("Price must be greater than zero."); return; }
    const discount = detailsForm.discount.trim() === "" ? 0 : Number(detailsForm.discount);
    if (!Number.isInteger(discount) || discount < 0 || discount > 100) { setError("Discount must be a whole number from 0 to 100."); return; }
    setSaving(true); setError("");
    try {
      // Price lives on the underlying Listing (payout_amount), not the MenuItem —
      // this is the only place a menu vendor can edit an item after creation, so
      // both writes need to succeed together.
      const priceFd = new FormData();
      priceFd.append("payout_amount", detailsForm.price);
      priceFd.append("discount_percent", String(discount));
      const [listingRes, itemRes] = await Promise.all([
        api.services.updateListing(detailsModal.listing, priceFd),
        api.services.updateMenuItem(detailsModal.id, {
          menu_category: detailsForm.menu_category || null,
          prep_time_minutes: detailsForm.prep_time_minutes ? Number(detailsForm.prep_time_minutes) : null,
          allergens: detailsForm.allergens.split(",").map(a => a.trim()).filter(Boolean),
          ingredients: detailsForm.ingredients,
          is_seasonal: detailsForm.is_seasonal,
          availability_window_start: detailsForm.availability_window_start || null,
          availability_window_end: detailsForm.availability_window_end || null,
        }),
      ]);
      if (!listingRes.ok) { const d = await listingRes.json(); setError(Object.values(d)[0]?.toString() || "Could not save price."); return; }
      if (!itemRes.ok) { const d = await itemRes.json(); setError(Object.values(d)[0]?.toString() || "Could not save."); return; }
      setDetailsModal(null);
      flash("Saved!");
      await loadAll();
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  };

  const toggleHidden = async (item: MenuItem) => {
    await api.services.updateMenuItem(item.id, { is_hidden: !item.is_hidden });
    await loadAll();
  };

  const toggleArchived = async (item: MenuItem) => {
    if (!item.is_archived && !confirm("Remove this item from the active menu? It's kept for past order history.")) return;
    await api.services.updateMenuItem(item.id, { is_archived: !item.is_archived });
    await loadAll();
  };

  const deleteItem = async (item: MenuItem) => {
    if (!confirm(`Delete "${item.listing_title}" permanently? This cannot be undone.`)) return;
    setError("");
    try {
      const res = await api.services.deleteListing(item.listing);
      if (res.ok || res.status === 204) { flash("Deleted."); await loadAll(); }
      else {
        // Backend refuses with a 400 if this item already has real orders
        // against it (data-loss guard) — surface that message directly
        // instead of a generic failure, so the vendor knows to Archive
        // instead.
        const d = await res.json().catch(() => ({}));
        setError(d.error || `Could not delete ${catalogItemLabel.toLowerCase()}.`);
      }
    } catch { setError("Network error."); }
  };

  // ── Menu categories (e.g. "Rice Dishes") ──────────────────────────────────
  const openCategoryCreate = () => { setCatForm(emptyCategoryForm); setEditingCat(null); setShowCatModal(true); };
  const openCategoryEdit = (c: MenuCategory) => { setCatForm({ name: c.name, display_order: c.display_order, is_active: c.is_active }); setEditingCat(c); setShowCatModal(true); };

  const saveCategory = async () => {
    if (!catForm.name.trim()) { setError("Category name is required."); return; }
    setSaving(true); setError("");
    try {
      const res = editingCat
        ? await api.services.updateMenuCategory(editingCat.id, catForm)
        : await api.services.createMenuCategory(catForm);
      if (!res.ok) { const d = await res.json(); setError(Object.values(d)[0]?.toString() || "Could not save category."); return; }
      setShowCatModal(false);
      await loadAll();
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  };

  const deleteCategory = async (id: number) => {
    if (!confirm("Delete this category? Items in it become uncategorized.")) return;
    await api.services.deleteMenuCategory(id);
    await loadAll();
  };

  // ── Add-on Library — vendor-level groups, reusable across every dish ─────
  const openLibraryGroupCreate = () => { setGroupForm(emptyLibraryGroupForm); setGroupModal({ editing: null, linkToMenuItemId: null }); };
  const openLibraryGroupEdit = (g: AddonGroup) => {
    setGroupForm({ name: g.name, is_required: g.is_required, min_selections: g.min_selections, max_selections: g.max_selections, display_order: g.display_order });
    setGroupModal({ editing: g, linkToMenuItemId: null });
  };
  // "New Group" from inside a dish's Customizations panel — creates the
  // group in the library AND immediately links it to that dish, so the
  // one-step feel of the old per-dish flow is preserved.
  const openNewGroupForItem = (menuItemId: number) => { setGroupForm(emptyLibraryGroupForm); setGroupModal({ editing: null, linkToMenuItemId: menuItemId }); };

  const saveGroup = async () => {
    setSaving(true); setError("");
    try {
      const res = groupModal?.editing
        ? await api.services.updateAddonGroup(groupModal.editing.id, groupForm)
        : await api.services.createAddonGroup(groupForm);
      if (!res.ok) { const d = await res.json(); setError(Object.values(d)[0]?.toString() || "Could not save customization group."); return; }
      if (!groupModal?.editing && groupModal?.linkToMenuItemId) {
        const created = await res.json();
        const linkRes = await api.services.linkAddonGroup({ menu_item: groupModal.linkToMenuItemId, addon_group: created.id });
        if (!linkRes.ok) {
          const d = await linkRes.json().catch(() => ({}));
          setError(Object.values(d)[0]?.toString() || "Group was created but could not be linked to this item.");
          return;
        }
      }
      setGroupModal(null);
      await loadAll();
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  };

  const deleteLibraryGroup = async (g: AddonGroup) => {
    const n = g.linked_menu_item_ids.length;
    const msg = n > 0
      ? `Delete "${g.name}"? It's currently used on ${n} ${n === 1 ? "dish" : "dishes"} — deleting it removes this customization from all of them.`
      : `Delete "${g.name}"?`;
    if (!confirm(msg)) return;
    await api.services.deleteAddonGroup(g.id);
    await loadAll();
  };

  // ── Linking a library group to (or unlinking it from) one dish ───────────
  const linkExistingGroup = async (menuItemId: number, addonGroupId: number) => {
    setError("");
    const res = await api.services.linkAddonGroup({ menu_item: menuItemId, addon_group: addonGroupId });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(Object.values(d)[0]?.toString() || "Could not link group.");
      return;
    }
    await loadAll();
  };

  const unlinkGroup = async (link: MenuItemAddonGroupLink) => {
    if (!confirm(`Remove "${link.name}" from this item? The group itself (and any other dish using it) is unaffected.`)) return;
    await api.services.unlinkAddonGroup(link.id);
    await loadAll();
  };

  const openOverrideEdit = (link: MenuItemAddonGroupLink) => {
    setOverrideForm({
      is_required_override: link.is_required_override === null ? "" : link.is_required_override ? "true" : "false",
      min_selections_override: link.min_selections_override === null ? "" : String(link.min_selections_override),
      max_selections_override: link.max_selections_override === null ? "" : String(link.max_selections_override),
    });
    setOverrideModal(link);
  };

  const saveOverride = async () => {
    if (!overrideModal) return;
    setSaving(true); setError("");
    try {
      const res = await api.services.updateAddonGroupLink(overrideModal.id, {
        is_required_override: overrideForm.is_required_override === "" ? null : overrideForm.is_required_override === "true",
        min_selections_override: overrideForm.min_selections_override === "" ? null : Number(overrideForm.min_selections_override),
        max_selections_override: overrideForm.max_selections_override === "" ? null : Number(overrideForm.max_selections_override),
      });
      if (!res.ok) { const d = await res.json(); setError(Object.values(d)[0]?.toString() || "Could not save override."); return; }
      setOverrideModal(null);
      await loadAll();
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  };

  // ── Customization options (add-ons) — always edited from the Library ─────
  const openAddonCreate = (groupId: number) => { setAddonForm(emptyAddonForm); setAddonModal({ groupId, editing: null }); };
  const openAddonEdit = (groupId: number, a: Addon) => {
    setAddonForm({ name: a.name, price_delta: a.price_delta, is_available: a.is_available, display_order: a.display_order });
    setAddonModal({ groupId, editing: a });
  };

  const saveAddon = async () => {
    setSaving(true); setError("");
    try {
      const res = addonModal?.editing
        ? await api.services.updateAddon(addonModal.editing.id, addonForm)
        : await api.services.createAddon({ ...addonForm, group: addonModal!.groupId });
      if (!res.ok) { const d = await res.json(); setError(Object.values(d)[0]?.toString() || "Could not save option."); return; }
      setAddonModal(null);
      await loadAll();
    } catch { setError("Network error."); }
    finally { setSaving(false); }
  };

  const deleteAddon = async (id: number) => {
    if (!confirm("Delete this option?")) return;
    await api.services.deleteAddon(id);
    await loadAll();
  };

  if (loading) return <LoadingSpinner />;

  if (notEnabled) {
    return (
      <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center">
        <ChefHat className="w-10 h-10 text-stone-200 mx-auto mb-3" />
        <p className="font-bold text-stone-900">{catalogLabel} isn't enabled for your account</p>
        <p className="text-stone-400 text-sm mt-1">This feature is only available to vendor types that support menu-based ordering.</p>
      </div>
    );
  }

  const sortedCategories = [...categories].sort((a, b) => a.display_order - b.display_order);
  const sortedGroups = [...groups].sort((a, b) => a.display_order - b.display_order);

  return (
    <div className="pb-4 space-y-6">
      {toast && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 px-6 py-3 rounded-full font-semibold text-white text-sm z-50 shadow-xl" style={{ background: TEAL }}>
          {toast}
        </div>
      )}

      <div className="flex items-center justify-between">
        <div>
          <p className="text-teal-600 text-xs tracking-[0.25em] uppercase font-bold mb-0.5">Manage</p>
          <h2 className="font-black text-stone-900 text-xl tracking-tight" style={HEADING_FONT}>{catalogLabel}</h2>
          <p className="text-stone-400 text-xs mt-0.5">{menuItems.length} {menuItems.length === 1 ? "item" : "items"}</p>
        </div>
        <button onClick={() => { setItemForm(emptyItemForm); setError(""); setShowItemForm(true); }}
          className="flex items-center gap-1.5 px-4 py-2 text-white rounded-full font-semibold text-sm transition active:scale-95" style={{ background: TEAL }}>
          <Plus className="w-4 h-4" /> Add {catalogItemLabel}
        </button>
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-600">{error}</div>}

      {menuItems.length > 0 && <StoreDiscountCard catalogLabel={catalogLabel} onSaved={async (msg) => { flash(msg); await loadAll(); }} />}

      {/* ── Menu items ── */}
      {menuItems.length === 0 ? (
        <EmptyState icon={ChefHat} message={`Nothing added yet — tap "Add ${catalogItemLabel}" to create your first one`} />
      ) : (
        <div className="space-y-3">
          {menuItems.map(item => {
            const isOpen = expanded === item.id;
            const listing = listings.find(l => l.id === item.listing);
            const linkedGroupIds = new Set(item.addon_groups.map(link => link.addon_group));
            const linkableGroups = sortedGroups.filter(g => !linkedGroupIds.has(g.id));
            return (
              <div key={item.id} className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
                <div className="p-4 flex items-center gap-3 cursor-pointer" onClick={() => setExpanded(isOpen ? null : item.id)}>
                  <ListingThumb src={listing?.image} alt={item.listing_title} fallbackIcon={ChefHat} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-stone-900 text-sm truncate">{item.listing_title}</p>
                    <p className="text-xs text-stone-400">
                      ₦{Number(item.listing_price).toLocaleString()}
                      {(listing?.discount_percent ?? 0) > 0 && <span className="ml-2 text-red-500 font-semibold">-{listing!.discount_percent}%</span>}
                      {item.is_hidden && <span className="ml-2 text-amber-600 font-semibold">Hidden</span>}
                      {item.is_archived && <span className="ml-2 text-stone-500 font-semibold">Archived</span>}
                    </p>
                  </div>
                  <AvailabilityBadge isAvailable={listing?.is_available ?? item.listing_is_available} />
                  <button onClick={(e) => { e.stopPropagation(); openDetails(item); }} className="p-1.5 text-stone-400 hover:text-stone-700"><Pencil className="w-3.5 h-3.5" /></button>
                </div>

                {isOpen && (
                  <div className="border-t border-stone-100 p-4 space-y-3 bg-stone-50/50">
                    <div className="flex gap-2">
                      <button onClick={() => toggleHidden(item)}
                        className={`flex-1 py-2 rounded-xl text-xs font-semibold transition ${item.is_hidden ? "bg-amber-100 text-amber-700" : "bg-stone-100 text-stone-600"}`}>
                        {item.is_hidden ? "Show to buyers" : "Hide from buyers"}
                      </button>
                      <button onClick={() => toggleArchived(item)}
                        className={`flex-1 py-2 rounded-xl text-xs font-semibold transition ${item.is_archived ? "bg-stone-200 text-stone-600" : "bg-red-50 text-red-600"}`}>
                        {item.is_archived ? "Restore" : "Archive"}
                      </button>
                      <button onClick={() => deleteItem(item)}
                        className="p-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition flex-shrink-0" title="Delete permanently">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-stone-500 uppercase tracking-wide">Customizations</p>
                      <div className="flex items-center gap-1.5">
                        {linkableGroups.length > 0 && (
                          <select
                            value=""
                            onChange={e => { if (e.target.value) linkExistingGroup(item.id, Number(e.target.value)); }}
                            className="text-xs rounded-full border border-stone-200 px-2 py-1 bg-white text-stone-600 max-w-[140px]"
                          >
                            <option value="">Link existing…</option>
                            {linkableGroups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                          </select>
                        )}
                        <button onClick={() => openNewGroupForItem(item.id)} className="flex items-center gap-1 px-2.5 py-1 rounded-full text-white text-xs font-semibold whitespace-nowrap" style={{ background: TEAL }}>
                          <Plus className="w-3 h-3" /> New Group
                        </button>
                      </div>
                    </div>

                    {item.addon_groups.length === 0 ? (
                      <p className="text-stone-400 text-xs">No customizations yet — link one from your Add-on Library below, or create a new one.</p>
                    ) : (
                      <div className="space-y-2">
                        {item.addon_groups.map(link => {
                          const overridden = link.is_required_override !== null || link.min_selections_override !== null || link.max_selections_override !== null;
                          return (
                            <div key={link.id} className="bg-white rounded-xl border border-stone-200 p-3">
                              <div className="flex items-center gap-2 mb-2">
                                <span className="text-sm font-semibold text-stone-800 flex-1">{link.name}</span>
                                <span className="text-[10px] text-stone-400">
                                  {link.is_required ? "Required" : "Optional"} · {link.min_selections}-{link.max_selections}
                                  {overridden && <span className="ml-1 text-teal-600 font-semibold">· custom</span>}
                                </span>
                                <button onClick={() => openOverrideEdit(link)} title="Override for this dish" className="p-1 text-stone-400 hover:text-stone-700"><Pencil className="w-3 h-3" /></button>
                                <button onClick={() => unlinkGroup(link)} title="Unlink from this dish" className="p-1 text-red-400 hover:text-red-600"><Trash2 className="w-3 h-3" /></button>
                              </div>
                              <div className="space-y-1">
                                {link.addons.map(a => (
                                  <div key={a.id} className="flex items-center gap-2 text-xs px-2 py-1.5 rounded-lg bg-stone-50">
                                    <span className="flex-1 text-stone-700">{a.name}</span>
                                    <span className="text-stone-500 font-medium">{Number(a.price_delta) >= 0 ? "+" : ""}₦{Number(a.price_delta).toLocaleString()}</span>
                                    {!a.is_available && <span className="text-[10px] text-red-500 font-semibold">Unavailable</span>}
                                  </div>
                                ))}
                                {link.addons.length === 0 && (
                                  <p className="text-[11px] text-stone-400 px-2">No options yet — add them from the Add-on Library below.</p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── Add-on Library (Phase 2) — reusable customization templates ── */}
      <section className="bg-white border border-stone-200 rounded-2xl p-4">
        <div className="flex items-center justify-between mb-3">
          <p className="font-bold text-stone-900 text-sm flex items-center gap-2"><BookOpen className="w-4 h-4 text-teal-600" /> Add-on Library</p>
          <button onClick={openLibraryGroupCreate} className="flex items-center gap-1 px-3 py-1.5 rounded-full text-white text-xs font-semibold" style={{ background: TEAL }}>
            <Plus className="w-3.5 h-3.5" /> New Group
          </button>
        </div>
        {sortedGroups.length === 0 ? (
          <p className="text-stone-400 text-sm py-2">Build reusable customizations here — e.g. "Spice Level" with Mild/Hot — then link them to as many dishes as you like.</p>
        ) : (
          <div className="space-y-2">
            {sortedGroups.map(g => (
              <div key={g.id} className="bg-stone-50 rounded-xl border border-stone-200 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-sm font-semibold text-stone-800 flex-1">{g.name}</span>
                  <span className="text-[10px] text-stone-400 flex items-center gap-1">
                    <Link2 className="w-3 h-3" /> {g.linked_menu_item_ids.length} {g.linked_menu_item_ids.length === 1 ? "dish" : "dishes"}
                  </span>
                  <span className="text-[10px] text-stone-400">
                    {g.is_required ? "Required" : "Optional"} · {g.min_selections}-{g.max_selections}
                  </span>
                  <button onClick={() => openLibraryGroupEdit(g)} className="p-1 text-stone-400 hover:text-stone-700"><Pencil className="w-3 h-3" /></button>
                  <button onClick={() => deleteLibraryGroup(g)} className="p-1 text-red-400 hover:text-red-600"><Trash2 className="w-3 h-3" /></button>
                </div>
                <div className="space-y-1">
                  {g.addons.map(a => (
                    <div key={a.id} className="flex items-center gap-2 text-xs px-2 py-1.5 rounded-lg bg-white">
                      <span className="flex-1 text-stone-700">{a.name}</span>
                      <span className="text-stone-500 font-medium">{Number(a.price_delta) >= 0 ? "+" : ""}₦{Number(a.price_delta).toLocaleString()}</span>
                      {!a.is_available && <span className="text-[10px] text-red-500 font-semibold">Unavailable</span>}
                      <button onClick={() => openAddonEdit(g.id, a)} className="p-1 text-stone-400 hover:text-stone-700"><Pencil className="w-3 h-3" /></button>
                      <button onClick={() => deleteAddon(a.id)} className="p-1 text-red-400 hover:text-red-600"><Trash2 className="w-3 h-3" /></button>
                    </div>
                  ))}
                  <button onClick={() => openAddonCreate(g.id)} className="text-xs text-teal-600 font-semibold flex items-center gap-1 px-2 py-1">
                    <Plus className="w-3 h-3" /> Add option
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Categories (e.g. "Rice Dishes", "Drinks") ── */}
      <section className="bg-white border border-stone-200 rounded-2xl p-4">
        <div className="flex items-center justify-between mb-3">
          <p className="font-bold text-stone-900 text-sm flex items-center gap-2"><Tag className="w-4 h-4 text-teal-600" /> Categories</p>
          <button onClick={openCategoryCreate} className="flex items-center gap-1 px-3 py-1.5 rounded-full text-white text-xs font-semibold" style={{ background: TEAL }}>
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </div>
        {sortedCategories.length === 0 ? (
          <p className="text-stone-400 text-sm py-2">Group your {catalogLabel.toLowerCase()} into sections like "Rice Dishes" or "Drinks" — optional.</p>
        ) : (
          <div className="space-y-1.5">
            {sortedCategories.map(c => (
              <div key={c.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-stone-50">
                <span className="flex-1 text-sm font-medium text-stone-800">{c.name}</span>
                {!c.is_active && <span className="text-[10px] font-bold text-stone-400 bg-stone-200 px-2 py-0.5 rounded-full">Inactive</span>}
                <button onClick={() => openCategoryEdit(c)} className="p-1.5 text-stone-400 hover:text-stone-700"><Pencil className="w-3.5 h-3.5" /></button>
                <button onClick={() => deleteCategory(c.id)} className="p-1.5 text-red-400 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Add Menu Item modal ── */}
      {showItemForm && (
        <Modal title={`Add ${catalogItemLabel}`} onClose={() => setShowItemForm(false)}>
          <Field label="Photo">
            <label className="w-24 h-24 rounded-xl border-2 border-dashed border-stone-200 flex items-center justify-center cursor-pointer hover:border-teal-400 transition overflow-hidden">
              {itemForm.imagePreview ? (
                <img src={itemForm.imagePreview} alt="" className="w-full h-full object-cover" />
              ) : (
                <ImagePlus className="w-6 h-6 text-stone-300" />
              )}
              <input type="file" accept="image/*" className="hidden" onChange={e => pickItemImage(e.target.files?.[0])} />
            </label>
          </Field>
          <Field label="Item name">
            <input value={itemForm.title} onChange={e => setItemForm(f => ({ ...f, title: e.target.value }))} className={inputCls} placeholder="e.g. Jollof Rice" />
          </Field>
          <Field label="Price (₦)">
            <input type="number" value={itemForm.price} onChange={e => setItemForm(f => ({ ...f, price: e.target.value }))} className={inputCls} placeholder="e.g. 2160" />
          </Field>
          <Field label="Description (optional)">
            <textarea value={itemForm.description} onChange={e => setItemForm(f => ({ ...f, description: e.target.value }))} rows={2} className={inputCls} placeholder="e.g. Smoky party jollof with plantain" />
          </Field>
          <SaveButton saving={saving} onClick={saveItem} label={`Add ${catalogItemLabel}`} />
          <p className="text-xs text-stone-400 text-center">Add customizations like "Protein" or "Extras" after creating the item.</p>
        </Modal>
      )}

      {/* ── Item details modal (category, prep time, allergens) ── */}
      {detailsModal && (
        <Modal title={`${catalogItemLabel} Details`} onClose={() => setDetailsModal(null)}>
          <Field label="Price (₦)">
            <input type="number" value={detailsForm.price} onChange={e => setDetailsForm(f => ({ ...f, price: e.target.value }))} className={inputCls} placeholder="e.g. 2160" />
          </Field>
          <Field label="Discount (%, optional)">
            <input type="number" min="0" max="100" step="1" value={detailsForm.discount} onChange={e => setDetailsForm(f => ({ ...f, discount: e.target.value }))} className={inputCls} placeholder="0 = no discount" />
            <p className="text-[11px] text-stone-400 mt-1">Comes off your price for this {catalogItemLabel.toLowerCase()}. Add-ons stay full price.</p>
          </Field>
          <Field label="Category">
            <select value={detailsForm.menu_category} onChange={e => setDetailsForm(f => ({ ...f, menu_category: e.target.value ? Number(e.target.value) : "" }))} className={inputCls}>
              <option value="">Uncategorized</option>
              {sortedCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Prep time (minutes, optional)">
            <input type="number" value={detailsForm.prep_time_minutes} onChange={e => setDetailsForm(f => ({ ...f, prep_time_minutes: e.target.value }))} className={inputCls} />
          </Field>
          <Field label="Allergens (comma-separated, optional)">
            <input value={detailsForm.allergens} onChange={e => setDetailsForm(f => ({ ...f, allergens: e.target.value }))} className={inputCls} placeholder="peanuts, dairy" />
          </Field>
          <Field label="Ingredients (optional)">
            <textarea value={detailsForm.ingredients} onChange={e => setDetailsForm(f => ({ ...f, ingredients: e.target.value }))} rows={2} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Available from (optional)">
              <input type="time" value={detailsForm.availability_window_start} onChange={e => setDetailsForm(f => ({ ...f, availability_window_start: e.target.value }))} className={inputCls} />
            </Field>
            <Field label="Available until (optional)">
              <input type="time" value={detailsForm.availability_window_end} onChange={e => setDetailsForm(f => ({ ...f, availability_window_end: e.target.value }))} className={inputCls} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-stone-600">
            <input type="checkbox" checked={detailsForm.is_seasonal} onChange={e => setDetailsForm(f => ({ ...f, is_seasonal: e.target.checked }))} /> Seasonal item
          </label>
          <SaveButton saving={saving} onClick={saveDetails} />
        </Modal>
      )}

      {/* ── Category modal ── */}
      {showCatModal && (
        <Modal title={editingCat ? "Edit Category" : "New Category"} onClose={() => setShowCatModal(false)}>
          <Field label="Name">
            <input value={catForm.name} onChange={e => setCatForm(f => ({ ...f, name: e.target.value }))} className={inputCls} placeholder="e.g. Rice Dishes" />
          </Field>
          <Field label="Display order">
            <input type="number" value={catForm.display_order} onChange={e => setCatForm(f => ({ ...f, display_order: Number(e.target.value) }))} className={inputCls} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-stone-600">
            <input type="checkbox" checked={catForm.is_active} onChange={e => setCatForm(f => ({ ...f, is_active: e.target.checked }))} /> Active
          </label>
          <SaveButton saving={saving} onClick={saveCategory} />
        </Modal>
      )}

      {/* ── Library group modal (create/edit a reusable customization) ── */}
      {groupModal && (
        <Modal title={groupModal.editing ? "Edit Customization Group" : "New Customization Group"} onClose={() => setGroupModal(null)}>
          <Field label="Name">
            <input value={groupForm.name} onChange={e => setGroupForm(f => ({ ...f, name: e.target.value }))} className={inputCls} placeholder="e.g. Protein" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Default min selections">
              <input type="number" min={0} value={groupForm.min_selections} onChange={e => setGroupForm(f => ({ ...f, min_selections: Number(e.target.value) }))} className={inputCls} />
            </Field>
            <Field label="Default max selections">
              <input type="number" min={1} value={groupForm.max_selections} onChange={e => setGroupForm(f => ({ ...f, max_selections: Number(e.target.value) }))} className={inputCls} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-stone-600">
            <input type="checkbox" checked={groupForm.is_required} onChange={e => setGroupForm(f => ({ ...f, is_required: e.target.checked }))} /> Required by default — buyer must choose
          </label>
          {!groupModal.editing && (
            <p className="text-xs text-stone-400">
              {groupModal.linkToMenuItemId
                ? "This will be linked to this dish right away — it'll also show up in your Add-on Library to reuse on other dishes."
                : "These are the defaults — any dish you link this to can override required/min/max just for itself."}
            </p>
          )}
          <SaveButton saving={saving} onClick={saveGroup} />
        </Modal>
      )}

      {/* ── Per-dish override modal ── */}
      {overrideModal && (
        <Modal title={`Override "${overrideModal.name}" for this dish`} onClose={() => setOverrideModal(null)}>
          <p className="text-xs text-stone-400">Leave a field on "Inherit" to use the Add-on Library group's own setting. Changing the group later won't affect anything you override here.</p>
          <Field label="Required">
            <select value={overrideForm.is_required_override} onChange={e => setOverrideForm(f => ({ ...f, is_required_override: e.target.value as "" | "true" | "false" }))} className={inputCls}>
              <option value="">Inherit from group</option>
              <option value="true">Required</option>
              <option value="false">Optional</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Min selections">
              <input type="number" min={0} value={overrideForm.min_selections_override} placeholder="Inherit" onChange={e => setOverrideForm(f => ({ ...f, min_selections_override: e.target.value }))} className={inputCls} />
            </Field>
            <Field label="Max selections">
              <input type="number" min={1} value={overrideForm.max_selections_override} placeholder="Inherit" onChange={e => setOverrideForm(f => ({ ...f, max_selections_override: e.target.value }))} className={inputCls} />
            </Field>
          </div>
          <SaveButton saving={saving} onClick={saveOverride} />
        </Modal>
      )}

      {/* ── Customization option modal ── */}
      {addonModal && (
        <Modal title={addonModal.editing ? "Edit Option" : "New Option"} onClose={() => setAddonModal(null)}>
          <Field label="Name">
            <input value={addonForm.name} onChange={e => setAddonForm(f => ({ ...f, name: e.target.value }))} className={inputCls} placeholder="e.g. Chicken" />
          </Field>
          <Field label="Price (₦ — can be negative to discount, e.g. removing an ingredient)">
            <input type="number" step="0.01" value={addonForm.price_delta} onChange={e => setAddonForm(f => ({ ...f, price_delta: e.target.value }))} className={inputCls} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-stone-600">
            <input type="checkbox" checked={addonForm.is_available} onChange={e => setAddonForm(f => ({ ...f, is_available: e.target.checked }))} /> Available
          </label>
          <SaveButton saving={saving} onClick={saveAddon} />
        </Modal>
      )}
    </div>
  );
}

const inputCls = "w-full px-4 py-2.5 rounded-xl border border-stone-200 text-stone-900 text-sm focus:outline-none focus:border-teal-500 bg-white";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs font-semibold text-stone-500 mb-1 block">{label}</label>
      {children}
    </div>
  );
}

function SaveButton({ saving, onClick, label = "Save" }: { saving: boolean; onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} disabled={saving}
      className="w-full py-3 rounded-full font-bold text-white text-sm disabled:opacity-50 transition" style={{ background: TEAL }}>
      {saving ? "Saving…" : label}
    </button>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-stone-900 text-lg" style={HEADING_FONT}>{title}</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center text-stone-500">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}


// One discount across every dish ("20% off everything this week"). Writes
// Listing.discount_percent on all of this vendor's menu items; checkout
// charges it via payments.cart_checkout.menu_base_payout. Dishes can still be
// adjusted one by one in their edit form afterwards.
function StoreDiscountCard({ catalogLabel, onSaved }: { catalogLabel: string; onSaved: (msg: string) => Promise<void> | void }) {
  const [current, setCurrent] = useState<number | null | undefined>(undefined); // null = dishes differ
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const refresh = async () => {
    try {
      const r = await api.services.storeDiscount();
      if (!r.ok) return;
      const d = await r.json();
      setCurrent(d.discount_percent);
      setValue(d.discount_percent ? String(d.discount_percent) : "");
    } catch { /* card stays in its loading state */ }
  };
  useEffect(() => { refresh(); }, []);

  const apply = async (pct: number) => {
    if (!Number.isInteger(pct) || pct < 0 || pct > 100) { setErr("Enter a whole number from 0 to 100."); return; }
    setBusy(true); setErr("");
    try {
      const r = await api.services.setStoreDiscount(pct);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d.error || "Could not save the discount."); return; }
      await refresh();
      await onSaved(pct > 0 ? `${pct}% off applied to ${d.item_count} items` : "Discount removed from all items");
    } catch { setErr("Network error."); }
    finally { setBusy(false); }
  };

  const active = typeof current === "number" && current > 0;
  const label = catalogLabel.toLowerCase();
  const status =
    current === undefined ? "Loading…"
    : active ? `${current}% off everything on your ${label} is live. Buyers see the sale price.`
    : current === null ? "Your items have different discounts. Set one % here to apply it to all of them."
    : `Set one % off for every item on your ${label}. It comes off your price; add-ons stay full price.`;

  return (
    <div className="bg-white border border-stone-200 rounded-2xl p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center flex-shrink-0">
          <Tag className="w-4 h-4 text-amber-600" />
        </div>
        <div className="min-w-0">
          <p className="font-semibold text-stone-900 text-sm">Store discount</p>
          <p className="text-xs text-stone-500 mt-0.5">{status}</p>
        </div>
      </div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input type="number" min="0" max="100" step="1" inputMode="numeric" value={value}
            onChange={e => setValue(e.target.value)} placeholder="e.g. 10"
            className="w-full pl-3 pr-8 py-2.5 border border-stone-200 rounded-xl text-sm focus:outline-none focus:border-teal-400" />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 text-sm">%</span>
        </div>
        <button onClick={() => apply(value.trim() === "" ? 0 : Number(value))} disabled={busy || current === undefined}
          className="px-4 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-50 active:scale-95 transition" style={{ background: TEAL }}>
          {busy ? "Saving…" : "Apply to all"}
        </button>
        {(active || current === null) && (
          <button onClick={() => apply(0)} disabled={busy}
            className="px-3 py-2.5 rounded-xl bg-stone-100 text-stone-600 text-sm font-semibold disabled:opacity-50">
            Remove
          </button>
        )}
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
    </div>
  );
}
