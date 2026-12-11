import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAdminAuth } from "../lib/auth.js";
import { sanitizeOfferInput } from "../lib/sanitize.js";

export const offersRouter = Router();

// GET /api/offers
offersRouter.get("/", async (req: Request, res: Response) => {
  try {
    const activeOnly = req.query.active === "true";
    const offers = await prisma.offer.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: { createdAt: "desc" },
    });
    return res.json(offers);
  } catch (error) {
    console.error("Error fetching offers:", error);
    return res.status(500).json({ error: "Failed to fetch offers" });
  }
});

// POST /api/offers (Admin only)
offersRouter.post("/", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const sanitized = sanitizeOfferInput(req.body);

    if (!sanitized || !sanitized.title) {
      return res.status(400).json({ error: "Title is required" });
    }

    const offer = await prisma.offer.create({
      data: {
        title: sanitized.title,
        description: sanitized.description,
        discountPercent: sanitized.discountPercent,
        scope: sanitized.scope,
        targetCategory: sanitized.targetCategory,
        productIds: sanitized.productIds,
        couponCode: sanitized.couponCode,
        bannerText: sanitized.bannerText,
        isActive: sanitized.isActive,
      },
    });

    if (offer.couponCode) {
      const code = offer.couponCode.trim().toUpperCase();
      await prisma.coupon.upsert({
        where: { code },
        update: { discountValue: offer.discountPercent, isActive: offer.isActive },
        create: { code, discountType: "PERCENTAGE", discountValue: offer.discountPercent, isActive: offer.isActive },
      }).catch(() => {});
    }

    return res.status(201).json(offer);
  } catch (error) {
    console.error("Error creating offer:", error);
    return res.status(500).json({ error: "Failed to create offer" });
  }
});

// PUT /api/offers/:id (Admin only)
offersRouter.put("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid offer ID" });

    const existingOffer = await prisma.offer.findUnique({ where: { id } });
    const sanitized = sanitizeOfferInput(req.body);

    const data: Record<string, unknown> = {};
    if (req.body.title !== undefined) data.title = sanitized?.title;
    if (req.body.description !== undefined) data.description = sanitized?.description;
    if (req.body.discountPercent !== undefined) data.discountPercent = sanitized?.discountPercent;
    if (req.body.scope !== undefined) data.scope = sanitized?.scope;
    if (req.body.targetCategory !== undefined) data.targetCategory = sanitized?.targetCategory;
    if (req.body.productIds !== undefined) data.productIds = sanitized?.productIds;
    if (req.body.couponCode !== undefined) data.couponCode = sanitized?.couponCode;
    if (req.body.bannerText !== undefined) data.bannerText = sanitized?.bannerText;
    if (req.body.isActive !== undefined) data.isActive = sanitized?.isActive;

    const offer = await prisma.offer.update({
      where: { id },
      data,
    });

    const oldCode = existingOffer?.couponCode?.trim().toUpperCase();
    const newCode = offer.couponCode?.trim().toUpperCase();

    if (oldCode && oldCode !== newCode) {
      const otherWithOld = await prisma.offer.findFirst({
        where: { id: { not: id }, isActive: true, couponCode: { equals: oldCode, mode: "insensitive" } },
      });
      if (!otherWithOld) {
        await prisma.coupon.deleteMany({ where: { code: oldCode } }).catch(() => {});
      }
    }

    if (newCode) {
      await prisma.coupon.upsert({
        where: { code: newCode },
        update: { discountValue: offer.discountPercent, isActive: offer.isActive },
        create: { code: newCode, discountType: "PERCENTAGE", discountValue: offer.discountPercent, isActive: offer.isActive },
      }).catch(() => {});
    }

    return res.json(offer);
  } catch (error) {
    console.error("Error updating offer:", error);
    return res.status(500).json({ error: "Failed to update offer" });
  }
});

// DELETE /api/offers/:id (Admin only)
offersRouter.delete("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid offer ID" });

    const existingOffer = await prisma.offer.findUnique({ where: { id } });
    await prisma.offer.delete({ where: { id } });

    const oldCode = existingOffer?.couponCode?.trim().toUpperCase();
    if (oldCode) {
      const otherWithCode = await prisma.offer.findFirst({
        where: { isActive: true, couponCode: { equals: oldCode, mode: "insensitive" } },
      });
      if (!otherWithCode) {
        await prisma.coupon.deleteMany({ where: { code: oldCode } }).catch(() => {});
      }
    }

    return res.json({ success: true, message: "Offer deleted" });
  } catch (error) {
    console.error("Error deleting offer:", error);
    return res.status(500).json({ error: "Failed to delete offer" });
  }
});

