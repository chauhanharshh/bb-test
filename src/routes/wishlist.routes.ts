import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";

export const wishlistRouter = Router();

// GET /api/wishlist?userId=1
wishlistRouter.get("/", async (req: Request, res: Response) => {
  try {
    const userId = parseInt(String(req.query.userId), 10);
    if (isNaN(userId)) {
      return res.status(400).json({ error: "Valid userId is required" });
    }

    const items = await prisma.wishlist.findMany({
      where: { userId },
      include: {
        product: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return res.json(items);
  } catch (error) {
    console.error("Error fetching wishlist:", error);
    return res.status(500).json({ error: "Failed to fetch wishlist" });
  }
});

// POST /api/wishlist (Add or toggle item)
wishlistRouter.post("/", async (req: Request, res: Response) => {
  try {
    const userId = parseInt(String(req.body?.userId), 10);
    const productId = parseInt(String(req.body?.productId), 10);

    if (isNaN(userId) || isNaN(productId)) {
      return res.status(400).json({ error: "Valid userId and productId are required" });
    }

    const existing = await prisma.wishlist.findUnique({
      where: { userId_productId: { userId, productId } },
    });

    if (existing) {
      await prisma.wishlist.delete({ where: { id: existing.id } });
      return res.json({ added: false, message: "Removed from wishlist" });
    }

    const created = await prisma.wishlist.create({
      data: { userId, productId },
      include: { product: true },
    });

    return res.status(201).json({ added: true, item: created });
  } catch (error) {
    console.error("Error updating wishlist:", error);
    return res.status(500).json({ error: "Failed to update wishlist" });
  }
});

// DELETE /api/wishlist/:id
wishlistRouter.delete("/:id", async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid wishlist ID" });

    await prisma.wishlist.delete({ where: { id } });
    return res.json({ success: true });
  } catch (error) {
    console.error("Error deleting wishlist item:", error);
    return res.status(500).json({ error: "Failed to remove from wishlist" });
  }
});
