import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAdminAuth } from "../lib/auth.js";
import { sanitizeString } from "../lib/sanitize.js";

export const couponsRouter = Router();

// GET /api/coupons (list all coupons - Admin, or active only with ?active=true)
couponsRouter.get("/", async (req: Request, res: Response) => {
  try {
    const activeOnly = req.query.active === "true";
    const coupons = await prisma.coupon.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: { createdAt: "desc" },
    });
    return res.json(coupons);
  } catch (error) {
    console.error("Error fetching coupons:", error);
    return res.status(500).json({ error: "Failed to fetch coupons" });
  }
});

// POST /api/coupons/validate (Public - check if coupon code is valid)
couponsRouter.post("/validate", async (req: Request, res: Response) => {
  try {
    const rawCode = sanitizeString(req.body?.code, 30).trim().toUpperCase();
    if (!rawCode) {
      return res.status(400).json({ error: "Coupon code is required" });
    }

    const coupon = await prisma.coupon.findFirst({
      where: { code: rawCode, isActive: true },
    });

    const now = new Date();
    if (
      coupon &&
      (!coupon.startDate || coupon.startDate <= now) &&
      (!coupon.endDate || coupon.endDate >= now)
    ) {
      return res.json({
        valid: true,
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
      });
    }

    // Fallback check against active Offers
    const offer = await prisma.offer.findFirst({
      where: {
        isActive: true,
        couponCode: { equals: rawCode, mode: "insensitive" },
      },
    });
    if (offer) {
      return res.json({
        valid: true,
        code: offer.couponCode || rawCode,
        discountType: "PERCENTAGE",
        discountValue: offer.discountPercent,
      });
    }

    return res.status(404).json({ valid: false, error: "Invalid or expired coupon code" });
  } catch (error) {
    console.error("Error validating coupon:", error);
    return res.status(500).json({ error: "Failed to validate coupon" });
  }
});

// POST /api/coupons (Admin only)
couponsRouter.post("/", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const code = sanitizeString(req.body?.code, 30).trim().toUpperCase();
    if (!code) return res.status(400).json({ error: "Coupon code is required" });

    const discountType =
      req.body?.discountType === "FLAT" ? "FLAT" : "PERCENTAGE";
    const discountValue = Math.max(0, Number(req.body?.discountValue) || 10);

    const coupon = await prisma.coupon.create({
      data: {
        code,
        discountType,
        discountValue,
        startDate: req.body?.startDate ? new Date(req.body.startDate) : new Date(),
        endDate: req.body?.endDate ? new Date(req.body.endDate) : null,
        isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true,
      },
    });

    return res.status(201).json(coupon);
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(409).json({ error: "Coupon code already exists" });
    }
    console.error("Error creating coupon:", error);
    return res.status(500).json({ error: "Failed to create coupon" });
  }
});

// PUT /api/coupons/:id (Admin only)
couponsRouter.put("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid coupon ID" });

    const data: Record<string, unknown> = {};
    if (req.body?.code !== undefined) {
      const code = sanitizeString(req.body.code, 30).trim().toUpperCase();
      if (!code) return res.status(400).json({ error: "Coupon code is required" });
      data.code = code;
    }
    if (req.body?.discountType !== undefined) {
      data.discountType = req.body.discountType === "FLAT" ? "FLAT" : "PERCENTAGE";
    }
    if (req.body?.discountValue !== undefined) {
      data.discountValue = Math.max(0, Number(req.body.discountValue) || 0);
    }
    if (req.body?.endDate !== undefined) {
      data.endDate = req.body.endDate ? new Date(req.body.endDate) : null;
    }
    if (req.body?.isActive !== undefined) {
      data.isActive = Boolean(req.body.isActive);
    }

    const coupon = await prisma.coupon.update({
      where: { id },
      data,
    });

    return res.json(coupon);
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(409).json({ error: "Coupon code already exists" });
    }
    console.error("Error updating coupon:", error);
    return res.status(500).json({ error: "Failed to update coupon" });
  }
});

// DELETE /api/coupons/:id (Admin only)
couponsRouter.delete("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid coupon ID" });

    await prisma.coupon.delete({ where: { id } });
    return res.json({ success: true });
  } catch (error) {
    console.error("Error deleting coupon:", error);
    return res.status(500).json({ error: "Failed to delete coupon" });
  }
});
