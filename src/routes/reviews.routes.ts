import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAdminAuth } from "../lib/auth.js";
import { sanitizeMultiline, sanitizeString, sanitizeEmail } from "../lib/sanitize.js";

export const reviewsRouter = Router();

// GET /api/reviews?productId=123
reviewsRouter.get("/", async (req: Request, res: Response) => {
  try {
    const productId = req.query.productId ? parseInt(String(req.query.productId), 10) : undefined;
    const reviews = await prisma.review.findMany({
      where: {
        status: true,
        ...(productId && !isNaN(productId) ? { productId } : {}),
      },
      include: {
        user: { select: { id: true, name: true } },
        product: { select: { id: true, name: true, imageUrl: true, images: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.json(reviews);
  } catch (error) {
    console.error("Error fetching reviews:", error);
    return res.status(500).json({ error: "Failed to fetch reviews" });
  }
});

// POST /api/reviews
reviewsRouter.post("/", async (req: Request, res: Response) => {
  try {
    const productId = parseInt(String(req.body?.productId), 10);
    if (isNaN(productId)) {
      return res.status(400).json({ error: "Valid productId is required" });
    }

    const rating = Math.min(5, Math.max(1, Math.round(Number(req.body?.rating) || 5)));
    const title = sanitizeString(req.body?.title, 120) || null;
    const comment = sanitizeMultiline(req.body?.comment, 1000) || null;
    const name = sanitizeString(req.body?.name, 80) || "Verified Customer";
    const email = sanitizeEmail(req.body?.email, 100);

    let userId = req.body?.userId ? parseInt(String(req.body.userId), 10) : NaN;
    if (isNaN(userId)) {
      const customerRole = await prisma.role.upsert({
        where: { roleName: "CUSTOMER" },
        update: {},
        create: { roleName: "CUSTOMER" },
      });
      const lookupEmail = email || `reviewer_${Date.now()}@babybloom.local`;
      const user = await prisma.user.upsert({
        where: { email: lookupEmail },
        update: {},
        create: {
          name,
          email: lookupEmail,
          password: "GUEST_ACCOUNT_NO_PASSWORD",
          roleId: customerRole.id,
        },
      });
      userId = user.id;
    }

    const review = await prisma.review.create({
      data: {
        userId,
        productId,
        rating,
        title,
        comment,
        status: true,
      },
      include: {
        user: { select: { id: true, name: true } },
        product: { select: { id: true, name: true, imageUrl: true, images: true } },
      },
    });

    return res.status(201).json(review);
  } catch (error) {
    console.error("Error creating review:", error);
    return res.status(500).json({ error: "Failed to create review" });
  }
});

// DELETE /api/reviews/:id (Admin only)
reviewsRouter.delete("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid review ID" });

    await prisma.review.delete({ where: { id } });
    return res.json({ success: true });
  } catch (error) {
    console.error("Error deleting review:", error);
    return res.status(500).json({ error: "Failed to delete review" });
  }
});
