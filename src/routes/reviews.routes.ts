import crypto from "crypto";
import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAdminAuth } from "../lib/auth.js";
import { sanitizeMultiline, sanitizeString, sanitizeEmail } from "../lib/sanitize.js";

export const reviewsRouter = Router();

function decodeOrderReviewCode(code: string): number | null {
  if (!code || typeof code !== "string") return null;
  try {
    const raw = Buffer.from(code.trim(), "base64url");
    if (raw.length !== 22) return null;

    const iv = raw.subarray(0, 8);
    const encBuf = raw.subarray(8, 12);
    const tag = raw.subarray(12, 22);

    const secret = process.env.REVIEW_TOKEN_SECRET || "babybloom-order-review-secret-2026";
    const key = crypto.createHash("sha256").update(secret).digest();
    const expectedTag = crypto
      .createHmac("sha256", key)
      .update(Buffer.concat([iv, encBuf]))
      .digest()
      .subarray(0, 10);

    if (!crypto.timingSafeEqual(tag, expectedTag)) return null;

    const mask = crypto.createHmac("sha256", key).update(iv).digest();
    const idBuf = Buffer.alloc(4);
    for (let i = 0; i < 4; i++) {
      idBuf[i] = encBuf[i] ^ mask[i];
    }

    const orderId = idBuf.readUInt32BE(0);
    return orderId > 0 ? orderId : null;
  } catch {
    return null;
  }
}

function verifyOrderReviewToken(orderId: number, token: string): boolean {
  if (!token || !Number.isFinite(orderId) || orderId <= 0) return false;
  const secret = process.env.REVIEW_TOKEN_SECRET || "babybloom-order-review-secret-2026";
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`babybloom-review-order-${orderId}`)
    .digest("hex")
    .slice(0, 32);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(String(token).trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCustomerMeta(rawCustomerName: string | null | undefined) {
  if (!rawCustomerName) return { name: "", email: "" };
  try {
    const parsed = JSON.parse(rawCustomerName);
    if (parsed && typeof parsed === "object") {
      return {
        name: typeof parsed.name === "string" ? parsed.name : "",
        email: typeof parsed.email === "string" ? parsed.email : "",
      };
    }
  } catch {
    // Plain text customerName
  }
  return { name: rawCustomerName, email: "" };
}

// GET /api/reviews/order?code=... (or ?orderId=24&token=...)
reviewsRouter.get("/order", async (req: Request, res: Response) => {
  try {
    const code = String(req.query.code || "");
    let orderId = parseInt(String(req.query.orderId || ""), 10);
    const token = String(req.query.token || "");

    if (code) {
      const decoded = decodeOrderReviewCode(code);
      if (!decoded) {
        return res.status(403).json({ error: "Invalid or expired order review link." });
      }
      orderId = decoded;
    } else if (isNaN(orderId) || !verifyOrderReviewToken(orderId, token)) {
      return res.status(403).json({ error: "Invalid or expired order review link." });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { id: true, name: true, email: true } },
        items: {
          include: {
            variant: { include: { images: { orderBy: { sortOrder: "asc" } } } },
            product: { select: { id: true, name: true, imageUrl: true, images: true } },
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found." });
    }

    if (order.status.toLowerCase() !== "approved") {
      return res.status(403).json({
        error: "Reviews are only available once your order is confirmed & approved.",
      });
    }

    const meta = parseCustomerMeta(order.customerName);
    const customerName = meta.name || order.user?.name || "Customer";
    const customerEmail = meta.email || order.user?.email || "";

    const productIds = Array.from(new Set(order.items.map((i) => i.productId)));
    let reviewUserId = order.userId;
    if (!reviewUserId && customerEmail) {
      const matchedUser = await prisma.user.findUnique({
        where: { email: customerEmail.toLowerCase() },
        select: { id: true },
      });
      if (matchedUser) reviewUserId = matchedUser.id;
    }

    const existingReviews =
      reviewUserId && productIds.length > 0
        ? await prisma.review.findMany({
            where: { userId: reviewUserId, productId: { in: productIds } },
            orderBy: { createdAt: "desc" },
          })
        : [];

    const reviewByProduct = new Map<number, (typeof existingReviews)[number]>();
    for (const r of existingReviews) {
      if (!reviewByProduct.has(r.productId)) reviewByProduct.set(r.productId, r);
    }

    const productMap = new Map<number, any>();
    for (const item of order.items) {
      const variantImg =
        item.variant?.images?.find((img) => img.isPrimary)?.imageUrl ||
        item.variant?.images?.[0]?.imageUrl;
      const img =
        variantImg ||
        item.product?.imageUrl ||
        (item.product?.images && item.product.images.length > 0 ? item.product.images[0] : null) ||
        null;
      const sizeLabel = item.variant?.size || item.ageGroup || "Standard";
      const existing = productMap.get(item.productId);
      const existingRev = reviewByProduct.get(item.productId) || null;

      if (existing) {
        existing.quantity += item.quantity;
        if (sizeLabel && !existing.sizes.includes(sizeLabel)) existing.sizes.push(sizeLabel);
      } else {
        productMap.set(item.productId, {
          productId: item.productId,
          name: item.product?.name || item.name,
          imageUrl: img,
          price: item.price,
          quantity: item.quantity,
          sizes: sizeLabel ? [sizeLabel] : [],
          existingReview: existingRev
            ? {
                id: existingRev.id,
                rating: existingRev.rating,
                title: existingRev.title,
                comment: existingRev.comment,
                createdAt: existingRev.createdAt,
              }
            : null,
        });
      }
    }

    return res.json({
      orderId: order.id,
      customerName,
      customerEmail,
      createdAt: order.createdAt,
      items: Array.from(productMap.values()),
    });
  } catch (error) {
    console.error("GET /api/reviews/order error:", error);
    return res.status(500).json({ error: "Failed to load order items for review." });
  }
});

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
    if (!comment) {
      return res.status(400).json({ error: "Please write a review comment." });
    }
    const name = sanitizeString(req.body?.name, 80) || "Verified Customer";
    const email = sanitizeEmail(req.body?.email, 100);

    let userId = req.body?.userId ? parseInt(String(req.body.userId), 10) : NaN;
    const reviewCode = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    let orderId = req.body?.orderId ? parseInt(String(req.body.orderId), 10) : NaN;
    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";

    if (reviewCode || (!isNaN(orderId) && token)) {
      if (reviewCode) {
        const decoded = decodeOrderReviewCode(reviewCode);
        if (!decoded) {
          return res.status(403).json({ error: "Invalid or expired review link." });
        }
        orderId = decoded;
      } else if (!verifyOrderReviewToken(orderId, token)) {
        return res.status(403).json({ error: "Invalid or expired review link." });
      }
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: {
          user: { select: { id: true, name: true, email: true } },
          items: { select: { productId: true } },
        },
      });
      if (!order || order.status.toLowerCase() !== "approved") {
        return res.status(403).json({
          error: "Only confirmed & approved orders can be reviewed.",
        });
      }
      if (!order.items.some((i) => i.productId === productId)) {
        return res.status(403).json({
          error: "You can only review products that were part of this order.",
        });
      }
      if (order.userId) {
        userId = order.userId;
      } else {
        const meta = parseCustomerMeta(order.customerName);
        const lookupEmail = email || meta.email || `order_${orderId}@babybloom.local`;
        const customerRole = await prisma.role.upsert({
          where: { roleName: "CUSTOMER" },
          update: {},
          create: { roleName: "CUSTOMER" },
        });
        const user = await prisma.user.upsert({
          where: { email: lookupEmail },
          update: {},
          create: {
            name: meta.name || name,
            email: lookupEmail,
            password: "GUEST_ACCOUNT_NO_PASSWORD",
            roleId: customerRole.id,
          },
        });
        userId = user.id;
      }
    } else if (!isNaN(userId)) {
      const hasOrder = await prisma.order.findFirst({
        where: {
          userId,
          status: "approved",
          items: { some: { productId } },
        },
        select: { id: true },
      });
      if (!hasOrder) {
        return res.status(403).json({
          error: "You can only rate and review products from your confirmed orders.",
        });
      }
    } else {
      if (!email) {
        return res.status(403).json({
          error: "Please enter the email address used in your confirmed order to review this product.",
        });
      }

      const matchingOrder = await prisma.order.findFirst({
        where: {
          status: "approved",
          items: { some: { productId } },
          OR: [
            { user: { email: { equals: email, mode: "insensitive" } } },
            { customerName: { contains: email, mode: "insensitive" } },
          ],
        },
        select: { id: true, userId: true },
      });

      if (!matchingOrder) {
        return res.status(403).json({
          error: "You can only rate and review products from your confirmed orders.",
        });
      }

      if (matchingOrder.userId) {
        userId = matchingOrder.userId;
      } else {
        const customerRole = await prisma.role.upsert({
          where: { roleName: "CUSTOMER" },
          update: {},
          create: { roleName: "CUSTOMER" },
        });
        const user = await prisma.user.upsert({
          where: { email },
          update: {},
          create: {
            name,
            email,
            password: "GUEST_ACCOUNT_NO_PASSWORD",
            roleId: customerRole.id,
          },
        });
        userId = user.id;
      }
    }

    const existingReview = await prisma.review.findFirst({
      where: { userId, productId },
      select: { id: true },
    });
    if (existingReview) {
      return res.status(409).json({ error: "You have already reviewed this product." });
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
