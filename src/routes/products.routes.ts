import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAdminAuth } from "../lib/auth.js";
import { sanitizeProductInput } from "../lib/sanitize.js";

export const productsRouter = Router();

// GET /api/products
productsRouter.get("/", async (req: Request, res: Response) => {
  try {
    await ensureProductColumns();
    const { category, search, minPrice, maxPrice, ageGroup } = req.query;

    const where: any = {};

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
      orderBy: { createdAt: "desc" },
    });

    res.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.json(products);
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
    });

    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    const enrichedProduct = {
      ...product,
      sizes: Array.isArray((product as any).sizes) ? (product as any).sizes : [],
    };

    return res.json(enrichedProduct);
  } catch (error) {
    console.error("Error fetching product:", error);
    return res.status(500).json({ error: "Failed to fetch product" });
  }
});

let productColumnsEnsured = false;
async function ensureProductColumns() {
  if (productColumnsEnsured) return;
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "images" TEXT[] DEFAULT ARRAY[]::TEXT[];
      ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "sizes" TEXT[] DEFAULT ARRAY[]::TEXT[];
    `);
    productColumnsEnsured = true;
  } catch (err) {
    console.warn("Could not ensure images/sizes columns on Product table:", err);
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

    const product = await prisma.product.create({
      data: {
        name: sanitized.name,
        description: sanitized.description,
        price: sanitized.price,
        stock: sanitized.stock,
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

    return res.status(201).json(product);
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
    if (req.body.price !== undefined) updateData.price = sanitized.price;
    if (req.body.stock !== undefined) updateData.stock = sanitized.stock;
    if (req.body.style !== undefined) updateData.style = sanitized.style;
    if (req.body.sizes !== undefined) updateData.sizes = sanitized.sizes;
    if (req.body.categories !== undefined || req.body.category !== undefined) {
      updateData.categories = sanitized.categories;
      updateData.category = sanitized.category;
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

    return res.json(product);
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

