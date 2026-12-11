import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAdminAuth } from "../lib/auth.js";
import { sanitizeProductInput } from "../lib/sanitize.js";

export const productsRouter = Router();

function enrichProductFromER(product: any) {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const variantImages = variants.flatMap((v: any) =>
    Array.isArray(v.images) ? v.images : []
  );
  variantImages.sort((a: any, b: any) => {
    if (a.isPrimary && !b.isPrimary) return -1;
    if (!a.isPrimary && b.isPrimary) return 1;
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });

  const erImageUrls = Array.from(
    new Set(variantImages.map((img: any) => img.imageUrl).filter(Boolean))
  ) as string[];
  const legacyImages = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
  const finalImages = erImageUrls.length > 0 ? erImageUrls : legacyImages;
  const primaryImage = erImageUrls[0] || product.imageUrl || finalImages[0] || null;

  const erSizes = Array.from(
    new Set(variants.map((v: any) => v.size).filter(Boolean))
  ) as string[];
  const legacySizes = Array.isArray(product.sizes) ? product.sizes.filter(Boolean) : [];
  const finalSizes = legacySizes.length > 0 ? legacySizes : erSizes;

  return {
    ...product,
    price: product.price ?? product.basePrice ?? variants[0]?.price ?? 0,
    basePrice: product.basePrice ?? product.price,
    gstRate: product.gstRate ?? ((product.price ?? 0) <= 1000 ? 5 : 12),
    totalStock: Math.max(product.totalStock ?? 0, product.stock ?? 0),
    isActive: product.isActive ?? true,
    category: product.categoryRel?.name || product.category,
    imageUrl: primaryImage,
    images: finalImages,
    sizes: finalSizes,
    variants,
  };
}

// GET /api/products
productsRouter.get("/", async (req: Request, res: Response) => {
  try {
    await ensureProductColumns();
    const { category, search, minPrice, maxPrice, ageGroup, includeInactive } = req.query;

    const where: any = {};
    if (includeInactive !== "true") {
      where.isActive = true;
    }

    if (typeof category === "string" && category && category !== "All Categories") {
      where.OR = [
        { category: { equals: category, mode: "insensitive" } },
        { categories: { has: category } },
      ];
    }

    if (typeof search === "string" && search.trim()) {
      where.name = { contains: search.trim(), mode: "insensitive" };
    }

    if (typeof ageGroup === "string" && ageGroup) {
      where.ageGroups = { has: ageGroup };
    }

    if (minPrice || maxPrice) {
      where.price = {};
      if (minPrice) where.price.gte = parseFloat(String(minPrice));
      if (maxPrice) where.price.lte = parseFloat(String(maxPrice));
    }

    const products = await prisma.product.findMany({
      where,
      include: {
        variants: {
          include: {
            images: { orderBy: { sortOrder: "asc" } },
          },
        },
        categoryRel: true,
        reviews: {
          select: { id: true, rating: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.json(products.map(enrichProductFromER));
  } catch (error) {
    console.error("Error fetching products:", error);
    return res.status(500).json({ error: "Failed to fetch products" });
  }
});

// GET /api/products/:id
productsRouter.get("/:id", async (req: Request, res: Response) => {
  try {
    await ensureProductColumns();
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: "Invalid product ID" });
    }

    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        variants: {
          include: {
            images: { orderBy: { sortOrder: "asc" } },
          },
        },
        categoryRel: true,
        reviews: {
          include: {
            user: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    return res.json(enrichProductFromER(product));
  } catch (error) {
    console.error("Error fetching product:", error);
    return res.status(500).json({ error: "Failed to fetch product" });
  }
});

let productColumnsEnsured = false;
async function ensureProductColumns() {
  if (productColumnsEnsured) return;
  const statements = [
    `ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "images" TEXT[] DEFAULT ARRAY[]::TEXT[]`,
    `ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "sizes" TEXT[] DEFAULT ARRAY[]::TEXT[]`,
    `ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "basePrice" DOUBLE PRECISION`,
    `ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "gstRate" DOUBLE PRECISION NOT NULL DEFAULT 5`,
    `ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "isGstInclusive" BOOLEAN NOT NULL DEFAULT true`,
    `ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "totalStock" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true`,
  ];
  let allSucceeded = true;
  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (err) {
      allSucceeded = false;
      console.warn("Could not ensure column on Product table:", sql, (err as Error)?.message);
    }
  }
  if (allSucceeded) {
    productColumnsEnsured = true;
  }
}

async function resolveCategoryId(categoryName?: string): Promise<number | null> {
  if (!categoryName) return null;
  const cat = await prisma.category.findFirst({
    where: { name: { equals: categoryName.trim(), mode: "insensitive" } },
    select: { id: true },
  });
  return cat ? cat.id : null;
}

async function resolvePrimaryAdminId(): Promise<number | null> {
  const admin = await prisma.admin.findFirst({ select: { id: true } });
  return admin ? admin.id : null;
}

/**
 * Syncs ER ProductVariant and ProductImage tables for a product
 * without breaking existing flat product fields.
 */
async function syncProductVariantsAndImages(product: {
  id: number;
  price: number;
  stock: number;
  sizes: string[];
  ageGroups: string[];
  ageGroup: string;
  images: string[];
  imageUrl: string | null;
}) {
  const rawSizes =
    product.sizes && product.sizes.length > 0
      ? product.sizes
      : product.ageGroups && product.ageGroups.length > 0
      ? product.ageGroups
      : [product.ageGroup || "Standard"];

  const uniqueSizes = Array.from(
    new Set(rawSizes.map((s) => String(s).trim()).filter(Boolean))
  );
  if (uniqueSizes.length === 0) uniqueSizes.push("Standard");

  const existingVariants = await prisma.productVariant.findMany({
    where: { productId: product.id },
    include: { images: true },
  });

  const existingBySize = new Map(existingVariants.map((v) => [v.size.toLowerCase(), v]));
  let primaryVariantId: number | null = existingVariants[0]?.id ?? null;

  for (const sz of uniqueSizes) {
    const existing = existingBySize.get(sz.toLowerCase());
    if (existing) {
      await prisma.productVariant.update({
        where: { id: existing.id },
        data: { price: product.price, stock: product.stock },
      });
      if (!primaryVariantId) primaryVariantId = existing.id;
    } else {
      const skuSlug = sz.replace(/[^a-zA-Z0-9]+/g, "").toUpperCase().slice(0, 10) || "STD";
      const created = await prisma.productVariant.create({
        data: {
          productId: product.id,
          sku: `BB-${product.id}-${skuSlug}`,
          size: sz,
          price: product.price,
          stock: product.stock,
        },
      });
      if (!primaryVariantId) primaryVariantId = created.id;
    }
  }

  // Sync ProductImage records on primary variant
  if (primaryVariantId) {
    const imgList =
      product.images && product.images.length > 0
        ? product.images
        : product.imageUrl
        ? [product.imageUrl]
        : [];
    const uniqueImgs = Array.from(new Set(imgList.filter(Boolean)));

    if (uniqueImgs.length > 0) {
      await prisma.productImage.deleteMany({
        where: { variantId: primaryVariantId },
      });
      await prisma.productImage.createMany({
        data: uniqueImgs.map((url, idx) => ({
          variantId: primaryVariantId!,
          imageUrl: url,
          isPrimary: idx === 0,
          sortOrder: idx,
        })),
      });
    }
  }
}

// POST /api/products (Admin only)
productsRouter.post("/", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    await ensureProductColumns();
    const sanitized = sanitizeProductInput(req.body);

    if (!sanitized || !sanitized.name) {
      return res.status(400).json({ error: "Valid product name is required" });
    }

    const [categoryId, adminId] = await Promise.all([
      resolveCategoryId(sanitized.category),
      resolvePrimaryAdminId(),
    ]);

    const product = await prisma.product.create({
      data: {
        name: sanitized.name,
        description: sanitized.description,
        basePrice: sanitized.basePrice,
        gstRate: sanitized.gstRate,
        isGstInclusive: sanitized.isGstInclusive,
        isActive: sanitized.isActive,
        categoryId,
        adminId,
        price: sanitized.price,
        stock: sanitized.stock,
        totalStock: sanitized.totalStock,
        category: sanitized.category,
        categories: sanitized.categories,
        ageGroup: sanitized.ageGroup,
        ageGroups: sanitized.ageGroups,
        style: sanitized.style,
        imageUrl: sanitized.imageUrl,
        images: sanitized.images,
        sizes: sanitized.sizes,
      } as any,
    });

    await syncProductVariantsAndImages(product);

    const enriched = await prisma.product.findUnique({
      where: { id: product.id },
      include: { variants: { include: { images: { orderBy: { sortOrder: "asc" } } } } },
    });

    return res.status(201).json(enriched || product);
  } catch (error) {
    console.error("Error creating product:", error);
    return res.status(500).json({ error: "Failed to create product" });
  }
});

// PUT /api/products/:id (Admin only)
productsRouter.put("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    await ensureProductColumns();
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: "Invalid product ID" });
    }

    const sanitized = sanitizeProductInput(req.body);
    if (!sanitized) {
      return res.status(400).json({ error: "Invalid product data" });
    }

    const updateData: any = {};
    if (req.body.name !== undefined) updateData.name = sanitized.name;
    if (req.body.description !== undefined) updateData.description = sanitized.description;
    if (req.body.price !== undefined) {
      updateData.price = sanitized.price;
      updateData.basePrice = sanitized.basePrice;
      updateData.gstRate = sanitized.gstRate;
    }
    if (req.body.basePrice !== undefined) updateData.basePrice = sanitized.basePrice;
    if (req.body.gstRate !== undefined) updateData.gstRate = sanitized.gstRate;
    if (req.body.isGstInclusive !== undefined) updateData.isGstInclusive = sanitized.isGstInclusive;
    if (req.body.stock !== undefined) updateData.stock = sanitized.stock;
    if (req.body.totalStock !== undefined) updateData.totalStock = sanitized.totalStock;
    if (req.body.style !== undefined) updateData.style = sanitized.style;
    if (req.body.sizes !== undefined) updateData.sizes = sanitized.sizes;
    if (req.body.isActive !== undefined) updateData.isActive = Boolean(req.body.isActive);
    if (req.body.categories !== undefined || req.body.category !== undefined) {
      updateData.categories = sanitized.categories;
      updateData.category = sanitized.category;
      const catId = await resolveCategoryId(sanitized.category);
      if (catId) updateData.categoryId = catId;
    }
    if (req.body.ageGroups !== undefined || req.body.ageGroup !== undefined) {
      updateData.ageGroups = sanitized.ageGroups;
      updateData.ageGroup = sanitized.ageGroup;
    }
    if (req.body.images !== undefined || req.body.imageUrl !== undefined) {
      updateData.images = sanitized.images;
      updateData.imageUrl = sanitized.imageUrl;
    }

    const product = await prisma.product.update({
      where: { id },
      data: updateData,
    });

    await syncProductVariantsAndImages(product);

    const enriched = await prisma.product.findUnique({
      where: { id: product.id },
      include: { variants: { include: { images: { orderBy: { sortOrder: "asc" } } } } },
    });

    return res.json(enriched || product);
  } catch (error) {
    console.error("Error updating product:", error);
    return res.status(500).json({ error: "Failed to update product" });
  }
});

// DELETE /api/products/:id (Admin only)
productsRouter.delete("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: "Invalid product ID" });
    }

    await prisma.product.delete({
      where: { id },
    });

    return res.json({ success: true, message: "Product deleted" });
  } catch (error) {
    console.error("Error deleting product:", error);
    return res.status(500).json({ error: "Failed to delete product" });
  }
});

