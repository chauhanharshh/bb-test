/**
 * BabyBloom Backend Input Sanitization Library
 * Protects against XSS, HTML injection, prototype pollution, and malformed inputs
 */

export function sanitizeString(val: unknown, maxLen = 255): string {
  if (val === null || val === undefined) return "";
  const str = typeof val === "string" ? val : String(val);

  return str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/javascript:/gi, "")
    .replace(/data:/gi, "")
    .replace(/[^\S\r\n]+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeMultiline(val: unknown, maxLen = 3000): string {
  if (val === null || val === undefined) return "";
  const str = typeof val === "string" ? val : String(val);

  return str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/javascript:/gi, "")
    .replace(/data:/gi, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeEmail(val: unknown, maxLen = 120): string {
  if (val === null || val === undefined) return "";
  const raw = sanitizeString(val, maxLen).toLowerCase().replace(/\s+/g, "");
  const emailRegex = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
  return emailRegex.test(raw) ? raw : "";
}

export function sanitizePhone(val: unknown, maxLen = 25): string {
  if (val === null || val === undefined) return "";
  const str = typeof val === "string" ? val : String(val);
  return str
    .replace(/[^\d+\-()\s]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeUrl(val: unknown, maxLen = 1000): string {
  if (val === null || val === undefined) return "";
  const str = String(val).trim();
  if (!str) return "";

  const lower = str.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("file:")
  ) {
    return "";
  }

  return str
    .replace(/[\x00-\x1F\x7F]/g, "")
    .replace(/[<>"'`]/g, "")
    .slice(0, maxLen);
}

export function sanitizeNumber(
  val: unknown,
  options?: { min?: number; max?: number; fallback?: number; integer?: boolean }
): number {
  const fallback = options?.fallback ?? 0;
  if (val === null || val === undefined || val === "") return fallback;

  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num) || Number.isNaN(num)) return fallback;

  let result = options?.integer ? Math.floor(num) : num;
  if (options?.min !== undefined && result < options.min) result = options.min;
  if (options?.max !== undefined && result > options.max) result = options.max;

  return result;
}

export function sanitizeStringArray(
  arr: unknown,
  maxItems = 100,
  maxItemLen = 100
): string[] {
  if (!Array.isArray(arr)) return [];
  const cleanList: string[] = [];
  const seen = new Set<string>();

  for (const item of arr) {
    if (cleanList.length >= maxItems) break;
    const clean = sanitizeString(item, maxItemLen);
    if (clean && !seen.has(clean.toLowerCase())) {
      cleanList.push(clean);
      seen.add(clean.toLowerCase());
    }
  }

  return cleanList;
}

export function sanitizeSlug(val: unknown, maxLen = 100): string {
  if (val === null || val === undefined) return "";
  return String(val)
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen);
}

export function sanitizeProductInput(body: any) {
  if (!body || typeof body !== "object") return null;

  const name = sanitizeString(body.name, 150);
  const description = sanitizeMultiline(body.description, 3000) || null;
  const price = sanitizeNumber(body.price, { min: 1, max: 1000000, fallback: 999 });
  const gstRate =
    body.gstRate !== undefined && body.gstRate !== null && body.gstRate !== ""
      ? sanitizeNumber(body.gstRate, { min: 0, max: 100, fallback: 5 })
      : price <= 1000
      ? 5
      : 12;
  const isGstInclusive =
    body.isGstInclusive !== undefined ? Boolean(body.isGstInclusive) : true;
  const basePrice =
    body.basePrice !== undefined && body.basePrice !== null && body.basePrice !== ""
      ? sanitizeNumber(body.basePrice, { min: 0, max: 1000000, fallback: price })
      : Number((price / (1 + gstRate / 100)).toFixed(2));
  const stock = sanitizeNumber(body.stock, { min: 0, max: 100000, fallback: 0, integer: true });
  const totalStock =
    body.totalStock !== undefined && body.totalStock !== null && body.totalStock !== ""
      ? Math.max(
          stock,
          sanitizeNumber(body.totalStock, { min: 0, max: 100000, fallback: stock, integer: true })
        )
      : stock;
  const isActive = body.isActive !== undefined ? Boolean(body.isActive) : true;
  const style = sanitizeString(body.style, 50) || "Regular";

  let categories = sanitizeStringArray(body.categories, 20, 60);
  if (categories.length === 0 && body.category) {
    const singleCat = sanitizeString(body.category, 60);
    if (singleCat) categories = [singleCat];
  }
  if (categories.length === 0) categories = ["Girls"];

  let ageGroups = sanitizeStringArray(body.ageGroups, 30, 50);
  if (ageGroups.length === 0 && body.ageGroup) {
    const singleAge = sanitizeString(body.ageGroup, 50);
    if (singleAge) ageGroups = [singleAge];
  }
  if (ageGroups.length === 0) ageGroups = ["0-1 Yrs"];

  const sizes = sanitizeStringArray(body.sizes, 40, 30);

  let images = Array.isArray(body.images)
    ? body.images.map((img: unknown) => sanitizeUrl(img, 1000)).filter(Boolean)
    : [];
  if (images.length === 0 && body.imageUrl) {
    const singleImg = sanitizeUrl(body.imageUrl, 1000);
    if (singleImg) images = [singleImg];
  }

  const category = categories[0] || "Girls";
  const ageGroup = ageGroups.join(", ") || "0-1 Yrs";
  const imageUrl = images[0] || (body.imageUrl ? sanitizeUrl(body.imageUrl, 1000) : null);

  return {
    name,
    description,
    price,
    basePrice,
    gstRate,
    isGstInclusive,
    stock,
    totalStock,
    isActive,
    category,
    categories,
    ageGroup,
    ageGroups,
    style,
    sizes,
    imageUrl,
    images,
  };
}

export function sanitizeCategoryInput(body: any) {
  if (!body || typeof body !== "object") return null;

  const name = sanitizeString(body.name, 80);
  const description = sanitizeMultiline(body.description, 500) || null;
  const imageUrl = sanitizeUrl(body.imageUrl || body.image, 1000) || null;
  const slug = sanitizeSlug(body.slug || name, 80);

  let subcategories: { name: string; slug: string }[] = [];
  if (Array.isArray(body.subcategories)) {
    const seen = new Set<string>();
    for (const sub of body.subcategories) {
      const subName = typeof sub === "string" ? sanitizeString(sub, 60) : sanitizeString(sub?.name, 60);
      if (subName && !seen.has(subName.toLowerCase())) {
        subcategories.push({
          name: subName,
          slug: sanitizeSlug(typeof sub === "object" && sub?.slug ? sub.slug : subName, 60),
        });
        seen.add(subName.toLowerCase());
      }
    }
  }

  return {
    name,
    slug,
    description,
    imageUrl,
    subcategories,
  };
}

export function sanitizeAgeRangeInput(body: any) {
  if (!body || typeof body !== "object") return null;
  const name = sanitizeString(body.name, 50);
  const order = sanitizeNumber(body.order, { min: 0, max: 10000, fallback: 0, integer: true });
  return { name, order };
}

export function sanitizeLabelSizeInput(body: any) {
  if (!body || typeof body !== "object") return null;
  const name = sanitizeString(body.name, 30);
  const order = sanitizeNumber(body.order, { min: 0, max: 10000, fallback: 0, integer: true });
  return { name, order };
}

export function sanitizeStoreProfileInput(body: any) {
  if (!body || typeof body !== "object") return {};

  return {
    storeName: sanitizeString(body.storeName, 100),
    tagline: sanitizeString(body.tagline, 150),
    ownerName: sanitizeString(body.ownerName, 80),
    gstNumber: sanitizeString(body.gstNumber, 30).toUpperCase(),
    phone: sanitizePhone(body.phone, 25),
    whatsappNumber: sanitizePhone(body.whatsappNumber, 25),
    email: sanitizeEmail(body.email, 100),
    addressLine1: sanitizeString(body.addressLine1, 150),
    addressLine2: sanitizeString(body.addressLine2, 150),
    city: sanitizeString(body.city, 60),
    state: sanitizeString(body.state, 60),
    pincode: sanitizeString(body.pincode, 15),
    instagramUrl: sanitizeUrl(body.instagramUrl, 300),
    facebookUrl: sanitizeUrl(body.facebookUrl, 300),
    aboutText: sanitizeMultiline(body.aboutText, 1500),

    codEnabled: Boolean(body.codEnabled),
    codNote: sanitizeString(body.codNote, 250),
    upiEnabled: Boolean(body.upiEnabled),
    upiId: sanitizeString(body.upiId, 80),
    upiQrUrl: sanitizeUrl(body.upiQrUrl, 1000),
    cardEnabled: Boolean(body.cardEnabled),
    netbankingEnabled: Boolean(body.netbankingEnabled),
    bankName: sanitizeString(body.bankName, 100),
    accountNumber: sanitizeString(body.accountNumber, 40),
    ifscCode: sanitizeString(body.ifscCode, 20).toUpperCase(),
    accountHolderName: sanitizeString(body.accountHolderName, 100),
  };
}

export function sanitizeBannerInput(body: any) {
  if (!body || typeof body !== "object") return null;
  return {
    imageUrl: sanitizeUrl(body.imageUrl, 1000),
    title: sanitizeString(body.title, 120),
    alt: sanitizeString(body.alt, 120) || "Babybloom Banner",
    linkUrl: sanitizeUrl(body.linkUrl, 500) || "/shop",
    order: sanitizeNumber(body.order, { min: 0, max: 10000, fallback: 0, integer: true }),
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
  };
}

export function sanitizeOfferInput(body: any) {
  if (!body || typeof body !== "object") return null;
  const parsedProductIds = Array.isArray(body.productIds)
    ? body.productIds
        .map((id: any) => sanitizeNumber(id, { min: 1, fallback: -1, integer: true }))
        .filter((id: number) => id > 0)
    : [];

  return {
    title: sanitizeString(body.title, 100),
    description: sanitizeMultiline(body.description, 500) || null,
    discountPercent: sanitizeNumber(body.discountPercent, { min: 0, max: 100, fallback: 10 }),
    scope: sanitizeString(body.scope, 30) || "SITEWIDE",
    targetCategory: sanitizeString(body.targetCategory, 60) || null,
    productIds: parsedProductIds,
    couponCode: sanitizeString(body.couponCode, 30).toUpperCase() || null,
    bannerText: sanitizeString(body.bannerText, 150) || null,
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
  };
}

export function sanitizeSectionInput(body: any) {
  if (!body || typeof body !== "object") return null;
  const parsedProductIds = Array.isArray(body.productIds)
    ? body.productIds
        .map((id: any) => sanitizeNumber(id, { min: 1, fallback: -1, integer: true }))
        .filter((id: number) => id > 0)
    : [];

  return {
    title: sanitizeString(body.title, 120),
    subtitle: sanitizeString(body.subtitle, 200) || null,
    badge: sanitizeString(body.badge, 50) || null,
    type: (sanitizeString(body.type, 40) || "CATEGORY") as any,
    category: sanitizeString(body.category, 60) || null,
    subcategory: sanitizeString(body.subcategory, 60) || null,
    minDiscount: body.minDiscount !== undefined && body.minDiscount !== null ? sanitizeNumber(body.minDiscount, { min: 0, max: 100, fallback: 0 }) : null,
    maxPrice: body.maxPrice !== undefined && body.maxPrice !== null ? sanitizeNumber(body.maxPrice, { min: 0, fallback: 0 }) : null,
    offerId: body.offerId ? sanitizeNumber(body.offerId, { min: 1, fallback: 0, integer: true }) : null,
    productIds: parsedProductIds,
    limit: sanitizeNumber(body.limit, { min: 1, max: 50, fallback: 6, integer: true }),
    order: sanitizeNumber(body.order, { min: 0, max: 10000, fallback: 0, integer: true }),
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
    viewAllUrl: sanitizeUrl(body.viewAllUrl, 500) || null,
  };
}

export function sanitizeOrderCartItem(item: any) {
  if (!item || typeof item !== "object") return null;
  return {
    id: sanitizeString(item.id, 40),
    name: sanitizeString(item.name, 120) || "BabyBloom Item",
    price: sanitizeNumber(item.price, { min: 1, max: 1000000, fallback: 1 }),
    quantity: sanitizeNumber(item.quantity, { min: 1, max: 100, fallback: 1, integer: true }),
    ageGroup: sanitizeString(item.ageGroup, 40) || "1-2 Yrs",
    imageUrl: sanitizeUrl(item.imageUrl, 1000) || null,
  };
}
