import prisma from "./prisma.js";

export interface Offer {
  id: number;
  title: string;
  description?: string | null;
  discountPercent: number;
  scope: string; // "SITEWIDE", "PRODUCTS", "CATEGORY"
  targetCategory?: string | null;
  productIds: number[];
  couponCode?: string | null;
  bannerText?: string | null;
  isActive: boolean;
}

export async function getActiveOffers(): Promise<Offer[]> {
  try {
    const offers = await prisma.offer.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
    });
    return offers;
  } catch (error) {
    console.error("Error fetching active offers:", error);
    return [];
  }
}

function matchesCategory(
  targetCategory: string | null | undefined,
  category: string | undefined,
  categories?: string[]
): boolean {
  if (!targetCategory) return false;
  const target = targetCategory.toLowerCase().trim();
  const all = [
    ...(category ? [category.toLowerCase().trim()] : []),
    ...(Array.isArray(categories) ? categories.map((c) => c.toLowerCase().trim()) : []),
  ];
  if (all.length === 0) return false;

  return all.some((c) => {
    if (c === target) return true;
    if (c.includes(target) || target.includes(c)) return true;
    const isNewbornTarget =
      target.includes("newborn") || target.includes("baby") || target.includes("infant");
    const isNewbornProd =
      c.includes("newborn") || c.includes("baby") || c.includes("infant");
    if (isNewbornTarget && isNewbornProd) return true;
    const isGirlsTarget = target.includes("girl");
    const isGirlsProd = c.includes("girl");
    if (isGirlsTarget && isGirlsProd) return true;
    const isBoysTarget = target.includes("boy");
    const isBoysProd = c.includes("boy");
    if (isBoysTarget && isBoysProd) return true;
    return false;
  });
}

export function calculateProductOffer(
  productId: number,
  category: string,
  price: number,
  activeOffers: Offer[],
  categories?: string[]
): {
  originalPrice: number;
  price: number;
  discountPercent: number;
  appliedOffer: Offer | null;
} {
  let bestOffer: Offer | null = null;
  let maxDiscount = 0;

  for (const offer of activeOffers) {
    if (!offer.isActive) continue;

    let applies = false;

    if (offer.scope === "SITEWIDE") {
      applies = true;
    } else if (
      offer.scope === "PRODUCTS" &&
      Array.isArray(offer.productIds) &&
      offer.productIds.some((id) => Number(id) === Number(productId))
    ) {
      applies = true;
    } else if (
      offer.scope === "CATEGORY" &&
      matchesCategory(offer.targetCategory, category, categories)
    ) {
      applies = true;
    }

    if (applies && offer.discountPercent > maxDiscount) {
      maxDiscount = offer.discountPercent;
      bestOffer = offer;
    }
  }

  if (bestOffer && maxDiscount > 0) {
    const discountedPrice = Math.round(price * (1 - maxDiscount / 100));
    return {
      originalPrice: price,
      price: discountedPrice,
      discountPercent: maxDiscount,
      appliedOffer: bestOffer,
    };
  }

  return {
    originalPrice: price,
    price: price,
    discountPercent: 0,
    appliedOffer: null,
  };
}

