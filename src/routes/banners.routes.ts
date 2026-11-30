import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAdminAuth } from "../lib/auth.js";
import { sanitizeBannerInput } from "../lib/sanitize.js";

export const bannersRouter = Router();

// GET /api/banners
bannersRouter.get("/", async (req: Request, res: Response) => {
  try {
    const activeOnly = req.query.active === "true";
    const banners = await prisma.banner.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
    });
    return res.json(banners);
  } catch (error) {
    console.error("Error fetching banners:", error);
    return res.status(500).json({ error: "Failed to fetch banners" });
  }
});

// POST /api/banners (Admin only)
bannersRouter.post("/", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const sanitized = sanitizeBannerInput(req.body);

    if (!sanitized || !sanitized.imageUrl) {
      return res.status(400).json({ error: "Valid image URL is required" });
    }

    const banner = await prisma.banner.create({
      data: {
        imageUrl: sanitized.imageUrl,
        title: sanitized.title,
        alt: sanitized.alt,
        linkUrl: sanitized.linkUrl,
        order: sanitized.order,
        isActive: sanitized.isActive,
      },
    });

    return res.status(201).json(banner);
  } catch (error) {
    console.error("Error creating banner:", error);
    return res.status(500).json({ error: "Failed to create banner" });
  }
});

// PUT /api/banners/:id (Admin only)
bannersRouter.put("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid banner ID" });

    const sanitized = sanitizeBannerInput(req.body);

    const data: Record<string, unknown> = {};
    if (req.body.imageUrl !== undefined) data.imageUrl = sanitized?.imageUrl;
    if (req.body.title !== undefined) data.title = sanitized?.title;
    if (req.body.alt !== undefined) data.alt = sanitized?.alt;
    if (req.body.linkUrl !== undefined) data.linkUrl = sanitized?.linkUrl;
    if (req.body.order !== undefined) data.order = sanitized?.order;
    if (req.body.isActive !== undefined) data.isActive = sanitized?.isActive;

    const banner = await prisma.banner.update({
      where: { id },
      data,
    });

    return res.json(banner);
  } catch (error) {
    console.error("Error updating banner:", error);
    return res.status(500).json({ error: "Failed to update banner" });
  }
});

// DELETE /api/banners/:id (Admin only)
bannersRouter.delete("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid banner ID" });

    await prisma.banner.delete({ where: { id } });
    return res.json({ success: true, message: "Banner deleted" });
  } catch (error) {
    console.error("Error deleting banner:", error);
    return res.status(500).json({ error: "Failed to delete banner" });
  }
});

