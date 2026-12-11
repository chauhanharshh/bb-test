import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import {
  sendOrderNotificationEmail,
  sendOrderApprovedEmailToCustomer,
  sendOrderRejectedEmailToCustomer,
  resolveFullImageUrl,
} from "../lib/email.js";
import { requireAdminAuth } from "../lib/auth.js";
import { getActiveOffers, calculateProductOffer } from "../lib/offers.js";
import { createOrGetInvoiceForOrder } from "../lib/invoices.js";
import { parseCustomerInfo } from "../lib/order-utils.js";
import { sanitizeString, sanitizeEmail, sanitizePhone, sanitizeMultiline } from "../lib/sanitize.js";

export const ordersRouter = Router();

// GET /api/orders - List all orders (Admin only)
ordersRouter.get("/", requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    const orders = await prisma.order.findMany({
      include: {
        user: {
          include: {
            addresses: true,
          },
        },
        items: {
          include: {
            variant: {
              include: {
                images: { orderBy: { sortOrder: "asc" } },
              },
            },
            product: {
              include: {
                variants: {
                  include: {
                    images: { orderBy: { sortOrder: "asc" } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Secondary fallback map to match products by ID or Name
    const prods = await prisma.product
      .findMany({
        include: {
          variants: {
            include: {
              images: { orderBy: { sortOrder: "asc" } },
            },
          },
        },
      })
      .catch(() => []);
    const productMap = new Map<string, any>();
    for (const p of prods) {
      productMap.set(`id_${p.id}`, p);
      productMap.set(p.name.trim().toLowerCase(), p);
    }

    const formatted = orders.map((order) => {
      const customer = parseCustomerInfo(order.customerName);
      const userAddress = order.user?.addresses?.[0]?.address;
      const items = (order.items || []).map((item) => {
        const prod =
          item.product ||
          productMap.get(`id_${item.productId}`) ||
          productMap.get(item.name?.trim().toLowerCase());
        const variantImg =
          item.variant?.images?.find((img) => img.isPrimary)?.imageUrl ||
          item.variant?.images?.[0]?.imageUrl ||
          prod?.variants?.[0]?.images?.find((img: any) => img.isPrimary)?.imageUrl ||
          prod?.variants?.[0]?.images?.[0]?.imageUrl;
        const imageUrl =
          variantImg || prod?.imageUrl || prod?.images?.[0] || null;

        return {
          ...item,
          productId: item.productId || prod?.id,
          subtotal: item.subtotal ?? item.price * item.quantity,
          imageUrl,
          product: prod || item.product || null,
        };
      });

      return {
        ...order,
        orderNo: order.orderNo || `BB-ORD-${String(order.id).padStart(4, "0")}`,
        total: order.totalAmount ?? order.total,
        customerName: customer.name || order.user?.name || "Customer",
        customerEmail: customer.email || order.user?.email || "",
        phone: customer.phone || order.user?.phone || "",
        address: customer.address || userAddress || "",
        paymentMethod: customer.paymentMethod,
        rawCustomerName: order.customerName,
        items,
      };
    });

    res.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.json(formatted);
  } catch (error) {
    console.error("Error fetching orders:", error);
    return res.status(500).json({ error: "Failed to fetch orders" });
  }
});

// GET /api/orders/:id
ordersRouter.get("/:id", async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: "Invalid order ID" });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            product: true,
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    return res.json(order);
  } catch (error) {
    console.error("Error fetching order:", error);
    return res.status(500).json({ error: "Failed to fetch order" });
  }
});

// POST /api/orders - Place a new order
ordersRouter.post("/", async (req: Request, res: Response) => {
  try {
    const { cart, customerName, customerEmail, phone, address, paymentMethod, appliedCoupon } = req.body as {
      cart: { id: string | number; name: string; price: number; quantity: number; ageGroup?: string }[];
      customerName?: string;
      customerEmail?: string;
      phone?: string;
      address?: string;
      paymentMethod?: string;
      appliedCoupon?: { code: string; percent: number } | null;
    };

    if (!cart || !Array.isArray(cart) || cart.length === 0) {
      return res.status(400).json({ error: "Cart is empty" });
    }

    // Verify products and prices server-side
    const productIdsInCart = Array.from(
      new Set(
        cart
          .map((i) => parseInt(String(i.id), 10))
          .filter((n) => !Number.isNaN(n))
      )
    );

    const [dbProductsForPricing, activeOffers] = await Promise.all([
      prisma.product.findMany({
        where: { id: { in: productIdsInCart } },
        include: {
          variants: {
            include: { images: { orderBy: { sortOrder: "asc" } } },
          },
        },
      }),
      getActiveOffers(),
    ]);

    const dbProductMap = new Map<number, (typeof dbProductsForPricing)[number]>();
    for (const p of dbProductsForPricing) {
      dbProductMap.set(p.id, p);
    }

    const validProductIds = new Set(dbProductsForPricing.map((p) => p.id));
    let fallbackProductId: number = dbProductsForPricing[0]?.id ?? 1;
    if (!dbProductsForPricing[0]) {
      const firstProduct = await prisma.product.findFirst({ select: { id: true } });
      if (firstProduct) fallbackProductId = firstProduct.id;
    }

    // Check stock
    for (const item of cart) {
      const pid = parseInt(String(item.id), 10);
      const dbProd = dbProductMap.get(pid);
      if (dbProd && dbProd.stock < item.quantity) {
        return res.status(400).json({
          error: `Insufficient stock for "${dbProd.name}". Only ${dbProd.stock} available.`,
        });
      }
    }

    const sanitizedCart = cart.map((item) => {
      const pid = parseInt(String(item.id), 10);
      const dbProd = !Number.isNaN(pid) ? dbProductMap.get(pid) : undefined;
      const safeQty = Math.max(1, Math.min(100, Math.floor(Number(item.quantity) || 1)));
      const safeName = dbProd?.name || sanitizeString(item.name, 120) || "BabyBloom Item";
      const finalProductId: number =
        !Number.isNaN(pid) && validProductIds.has(pid)
          ? pid
          : fallbackProductId;

      let safePrice = Math.max(1, Number(item.price) || 1);

      if (dbProd) {
        const basePrice = dbProd.price;
        const offer = calculateProductOffer(dbProd.id, dbProd.category, basePrice, activeOffers, dbProd.categories);
        const offerPrice = offer.price;

        if (offerPrice < basePrice) {
          // An active product, category, or sitewide offer is active
          safePrice = offerPrice;
        } else if (item.price < basePrice) {
          // Customer received valid offer on client; preserve offer price if within safe discount range (>= 15% of MRP)
          if (item.price >= Math.floor(basePrice * 0.15)) {
            safePrice = Math.round(Number(item.price));
          } else {
            safePrice = basePrice;
          }
        } else {
          safePrice = basePrice;
        }
      }

      return {
        ...item,
        productId: finalProductId,
        name: safeName,
        price: safePrice,
        quantity: safeQty,
        ageGroup: sanitizeString(item.ageGroup, 40) || "0-1 Yrs",
      };
    });

    const subtotal = sanitizedCart.reduce((sum, item) => sum + item.price * item.quantity, 0);

    // Validate Coupon if applied (checks Offer table and ER Coupon table)
    let validatedCouponCode: string | null = null;
    let validatedCouponPercent = 0;
    let couponDiscount = 0;

    if (appliedCoupon && appliedCoupon.code) {
      const cleanCoupon = sanitizeString(appliedCoupon.code, 30).trim().toUpperCase();
      const matchedOffer = activeOffers.find(
        (o) => o.couponCode && o.couponCode.trim().toUpperCase() === cleanCoupon
      );

      if (matchedOffer && matchedOffer.discountPercent > 0) {
        validatedCouponCode = matchedOffer.couponCode || cleanCoupon;
        validatedCouponPercent = matchedOffer.discountPercent;
        couponDiscount = Math.round((subtotal * validatedCouponPercent) / 100);
      } else {
        const dbCoupon = await prisma.coupon.findFirst({
          where: { code: cleanCoupon, isActive: true },
        });
        const now = new Date();
        const isWithinDates =
          dbCoupon &&
          (!dbCoupon.startDate || dbCoupon.startDate <= now) &&
          (!dbCoupon.endDate || dbCoupon.endDate >= now);

        if (dbCoupon && isWithinDates && dbCoupon.discountValue > 0) {
          validatedCouponCode = dbCoupon.code;
          if (dbCoupon.discountType === "FLAT") {
            couponDiscount = Math.min(subtotal, Math.round(dbCoupon.discountValue));
            validatedCouponPercent = subtotal > 0 ? Math.round((couponDiscount / subtotal) * 100) : 0;
          } else {
            validatedCouponPercent = dbCoupon.discountValue;
            couponDiscount = Math.round((subtotal * validatedCouponPercent) / 100);
          }
        } else if (cleanCoupon === "BABYBLOOM10") {
          validatedCouponCode = "BABYBLOOM10";
          validatedCouponPercent = 10;
          couponDiscount = Math.round((subtotal * 10) / 100);
        }
      }
    }

    const total = Math.max(1, subtotal - couponDiscount);

    const safeCustomerName = sanitizeString(customerName, 80) || "Store Customer";
    const safeCustomerEmail = sanitizeEmail(customerEmail, 100);
    const safePhone = sanitizePhone(phone, 20);
    const safeAddress = sanitizeMultiline(address, 300);
    const safePaymentMethod = sanitizeString(paymentMethod, 30) || "COD";

    // Encode full customer details in customerName string safely (JSON)
    const customerInfoJson = JSON.stringify({
      name: safeCustomerName,
      email: safeCustomerEmail,
      phone: safePhone,
      address: safeAddress,
      paymentMethod: safePaymentMethod,
      subtotal,
      couponCode: validatedCouponCode,
      couponPercent: validatedCouponPercent,
      couponDiscount,
    });

    // Resolve or create ER User & Address for customer
    let orderUserId: number | null = null;
    if (safeCustomerEmail || safePhone) {
      try {
        const customerRole = await prisma.role.upsert({
          where: { roleName: "CUSTOMER" },
          update: {},
          create: { roleName: "CUSTOMER" },
        });
        const lookupEmail =
          safeCustomerEmail ||
          `guest_${safePhone.replace(/[^0-9]/g, "")}@babybloom.local`;

        let user = await prisma.user.findUnique({ where: { email: lookupEmail } });
        if (!user) {
          user = await prisma.user.create({
            data: {
              name: safeCustomerName,
              email: lookupEmail,
              password: "GUEST_ACCOUNT_NO_PASSWORD",
              phone: safePhone || null,
              roleId: customerRole.id,
            },
          });
        }
        orderUserId = user.id;

        if (safeAddress) {
          const existingAddr = await prisma.address.findFirst({
            where: { userId: user.id, address: safeAddress },
          });
          if (!existingAddr) {
            await prisma.address.create({
              data: {
                userId: user.id,
                fullName: safeCustomerName,
                address: safeAddress,
                city: "",
                state: "",
                pincode: "",
                type: "HOME",
              },
            });
          }
        }
      } catch (userErr) {
        console.warn("Could not link ER User/Address for order:", userErr);
      }
    }

    // Resolve ProductVariants for OrderItems
    const variantsForProducts = await prisma.productVariant.findMany({
      where: { productId: { in: productIdsInCart } },
    });

    const itemsWithVariants = sanitizedCart.map((item) => {
      const matchingVariants = variantsForProducts.filter((v) => v.productId === item.productId);
      const exactVariant = matchingVariants.find(
        (v) => v.size.trim().toLowerCase() === item.ageGroup.trim().toLowerCase()
      );
      const variantId = exactVariant?.id ?? matchingVariants[0]?.id ?? null;
      return {
        ...item,
        variantId,
        subtotal: Number((item.price * item.quantity).toFixed(2)),
      };
    });

    // Database transaction: create order and decrement product/variant stock
    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          customerName: customerInfoJson,
          total,
          totalAmount: total,
          orderDate: new Date(),
          userId: orderUserId,
          status: "pending",
          items: {
            create: itemsWithVariants.map((item) => ({
              productId: item.productId,
              variantId: item.variantId,
              name: item.name,
              price: item.price,
              quantity: item.quantity,
              subtotal: item.subtotal,
              ageGroup: item.ageGroup,
            })),
          },
        },
        include: {
          items: true,
        },
      });

      const orderNo = `BB-ORD-${String(created.id).padStart(4, "0")}`;
      const updatedOrder = await tx.order.update({
        where: { id: created.id },
        data: { orderNo },
        include: { items: true },
      });

      for (const item of itemsWithVariants) {
        if (!Number.isNaN(item.productId) && validProductIds.has(item.productId)) {
          await tx.product.update({
            where: { id: item.productId },
            data: {
              stock: {
                decrement: item.quantity,
              },
            },
          }).catch(() => {});
          await tx.$executeRawUnsafe(
            `UPDATE "Product" SET "totalStock" = GREATEST(0, COALESCE(NULLIF("totalStock", 0), "stock" + $1) - $1) WHERE id = $2`,
            item.quantity,
            item.productId
          ).catch(() => {});
        }
        if (item.variantId) {
          await tx.productVariant.update({
            where: { id: item.variantId },
            data: {
              stock: {
                decrement: item.quantity,
              },
            },
          }).catch(() => {});
        }
      }

      return updatedOrder;
    });

    // Auto-generate invoice in background
    createOrGetInvoiceForOrder(order.id).catch((err) =>
      console.warn("Auto-invoice generation error:", err)
    );

    // Send email notifications in background
    sendOrderNotificationEmail({
      orderId: order.id,
      orderNo: order.orderNo,
      customerName: safeCustomerName,
      customerEmail: safeCustomerEmail,
      phone: safePhone,
      address: safeAddress,
      paymentMethod: safePaymentMethod,
      total,
      subtotal,
      couponCode: validatedCouponCode || undefined,
      couponDiscount: couponDiscount > 0 ? couponDiscount : undefined,
      items: sanitizedCart.map((it) => {
        const dbProd = dbProductMap.get(it.productId);
        const variantImg =
          dbProd?.variants?.[0]?.images?.find((img) => img.isPrimary)?.imageUrl ||
          dbProd?.variants?.[0]?.images?.[0]?.imageUrl;
        const resolvedImg =
          variantImg ||
          dbProd?.imageUrl ||
          (dbProd?.images && dbProd.images.length > 0 ? dbProd.images[0] : null) ||
          (it as any).imageUrl ||
          null;
        return {
          name: it.name,
          price: it.price,
          quantity: it.quantity,
          ageGroup: it.ageGroup,
          imageUrl: resolvedImg,
        };
      }),
    }).catch((err) => console.warn("Email sending error:", err));

    return res.status(201).json({
      success: true,
      orderId: order.id,
      ...order,
    });
  } catch (error: any) {
    console.error("Error creating order:", error);
    return res.status(500).json({ error: error.message || "Failed to create order" });
  }
});

async function sendStatusEmailForOrder(
  order: any,
  targetStatus: "approved" | "rejected"
): Promise<{
  customerEmailSent: boolean;
  resolvedEmail: string;
  invoiceNumber: string;
  emailReason: string;
}> {
  let customerEmailSent = false;
  let invoiceNumber = "";
  let emailReason = "";
  let resolvedEmail = "";

  try {
    const parsedCustomer = parseCustomerInfo(order.customerName);
    const userAddress = order.user?.addresses?.[0]?.address;
    const resolvedName = parsedCustomer.name || order.user?.name || "Customer";
    resolvedEmail = parsedCustomer.email || order.user?.email || "";
    const resolvedPhone = parsedCustomer.phone || order.user?.phone || "";
    const resolvedAddress = parsedCustomer.address || userAddress || "";
    const resolvedTotal = order.totalAmount ?? order.total;

    if (!resolvedEmail || !resolvedEmail.includes("@") || resolvedEmail.endsWith("@babybloom.local")) {
      emailReason = "No valid customer email address on this order.";
      console.warn(`[Order #${order.id} ${targetStatus}] Email skipped: ${emailReason}`);
      return { customerEmailSent, resolvedEmail, invoiceNumber, emailReason };
    }

    const prods = await prisma.product
      .findMany({
        include: {
          variants: {
            include: { images: { orderBy: { sortOrder: "asc" } } },
          },
        },
      })
      .catch(() => []);

    const prodNameMap = new Map<string, string>();
    for (const p of prods) {
      const vImg =
        p.variants?.[0]?.images?.find((img) => img.isPrimary)?.imageUrl ||
        p.variants?.[0]?.images?.[0]?.imageUrl;
      const img = vImg || p.imageUrl || (p.images && p.images.length > 0 ? p.images[0] : null);
      if (img) {
        prodNameMap.set(p.name.trim().toLowerCase(), img);
      }
    }

    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://www.babyybloom.com";

    const emailItems = (order.items || []).map((i: any) => {
      const vImg =
        i.variant?.images?.find((img: any) => img.isPrimary)?.imageUrl ||
        i.variant?.images?.[0]?.imageUrl ||
        i.product?.variants?.[0]?.images?.find((img: any) => img.isPrimary)?.imageUrl ||
        i.product?.variants?.[0]?.images?.[0]?.imageUrl;
      const rawImg =
        vImg ||
        i.product?.imageUrl ||
        (i.product?.images && i.product.images.length > 0 ? i.product.images[0] : null) ||
        prodNameMap.get((i.name || "").trim().toLowerCase()) ||
        null;
      return {
        name: i.name,
        price: i.price,
        quantity: i.quantity,
        ageGroup: i.variant?.size || i.ageGroup,
        imageUrl: resolveFullImageUrl(rawImg, baseUrl),
      };
    });

    if (targetStatus === "approved") {
      let generatedInvoice: any = null;
      try {
        generatedInvoice = await createOrGetInvoiceForOrder(order.id);
        if (generatedInvoice?.invoiceNumber) {
          invoiceNumber = generatedInvoice.invoiceNumber;
        }
      } catch (invErr) {
        console.error(`[Order #${order.id}] Invoice generation failed (continuing email):`, invErr);
      }

      const emailRes = await sendOrderApprovedEmailToCustomer({
        orderId: order.id,
        orderNo: order.orderNo,
        invoiceNumber: generatedInvoice?.invoiceNumber,
        invoice: generatedInvoice,
        customerName: resolvedName,
        customerEmail: resolvedEmail,
        phone: resolvedPhone,
        address: resolvedAddress,
        paymentMethod: parsedCustomer.paymentMethod,
        total: resolvedTotal,
        subtotal: parsedCustomer.subtotal,
        couponCode: parsedCustomer.couponCode,
        couponDiscount: parsedCustomer.couponDiscount,
        items: emailItems,
        baseUrl,
      });
      customerEmailSent = Boolean(emailRes?.success);
      if (!customerEmailSent) {
        emailReason = (emailRes as any)?.error?.message || "SMTP delivery failed";
      }
    } else {
      const emailRes = await sendOrderRejectedEmailToCustomer({
        orderId: order.id,
        orderNo: order.orderNo,
        customerName: resolvedName,
        customerEmail: resolvedEmail,
        phone: resolvedPhone,
        address: resolvedAddress,
        paymentMethod: parsedCustomer.paymentMethod,
        total: resolvedTotal,
        subtotal: parsedCustomer.subtotal,
        couponCode: parsedCustomer.couponCode,
        couponDiscount: parsedCustomer.couponDiscount,
        items: emailItems,
        baseUrl,
      });
      customerEmailSent = Boolean(emailRes?.success);
      if (!customerEmailSent) {
        emailReason = (emailRes as any)?.error?.message || "SMTP delivery failed";
      }
    }
  } catch (err: any) {
    console.error("[Backend Status Email Error]:", err);
    emailReason = err?.message || "Unexpected error while sending email";
  }

  return { customerEmailSent, resolvedEmail, invoiceNumber, emailReason };
}

// PATCH /api/orders/:id - Update order status (Admin only)
ordersRouter.patch("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: "Invalid order ID" });
    }

    const trimmedStatus = sanitizeString(req.body?.status, 20).toLowerCase();
    if (!["pending", "approved", "rejected"].includes(trimmedStatus)) {
      return res.status(400).json({ error: "Valid order status is required (pending, approved, rejected)" });
    }

    const order = await prisma.order.update({
      where: { id },
      data: { status: trimmedStatus },
      include: {
        user: {
          include: { addresses: true },
        },
        items: {
          include: {
            variant: {
              include: { images: { orderBy: { sortOrder: "asc" } } },
            },
            product: {
              include: {
                variants: {
                  include: { images: { orderBy: { sortOrder: "asc" } } },
                },
              },
            },
          },
        },
      },
    });

    let customerEmailSent = false;
    let invoiceNumber = "";
    let emailReason = "";

    if (trimmedStatus === "approved" || trimmedStatus === "rejected") {
      const emailResult = await sendStatusEmailForOrder(order, trimmedStatus as "approved" | "rejected");
      customerEmailSent = emailResult.customerEmailSent;
      invoiceNumber = emailResult.invoiceNumber;
      emailReason = emailResult.emailReason;
    }

    return res.json({
      ...order,
      customerEmailSent,
      invoiceNumber,
      ...(emailReason ? { emailReason } : {}),
    });
  } catch (error) {
    console.error("Error updating order:", error);
    return res.status(500).json({ error: "Failed to update order" });
  }
});

// POST /api/orders/:id/resend-email - Resend status email to that specific order's customer (Admin only)
ordersRouter.post("/:id/resend-email", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: "Invalid order ID" });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        user: {
          include: { addresses: true },
        },
        items: {
          include: {
            variant: {
              include: { images: { orderBy: { sortOrder: "asc" } } },
            },
            product: {
              include: {
                variants: {
                  include: { images: { orderBy: { sortOrder: "asc" } } },
                },
              },
            },
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const status = String(order.status || "").toLowerCase();
    if (status !== "approved" && status !== "rejected") {
      return res.status(400).json({
        error: "Only approved or rejected orders can be emailed.",
      });
    }

    const emailResult = await sendStatusEmailForOrder(order, status as "approved" | "rejected");

    if (!emailResult.customerEmailSent) {
      return res.status(400).json({
        success: false,
        customerEmailSent: false,
        customerEmail: emailResult.resolvedEmail,
        error: emailResult.emailReason || "Failed to send email.",
      });
    }

    return res.json({
      success: true,
      customerEmailSent: true,
      customerEmail: emailResult.resolvedEmail,
      invoiceNumber: emailResult.invoiceNumber,
    });
  } catch (error) {
    console.error("Error resending order email:", error);
    return res.status(500).json({ error: "Failed to resend order email" });
  }
});

// GET /api/orders/:id/reviews - Fetch reviews submitted by this order's customer for items in this order (Admin only)
ordersRouter.get("/:id/reviews", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: "Invalid order ID" });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true } },
        items: { select: { productId: true, name: true } },
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const parsedCustomer = parseCustomerInfo(order.customerName);
    const customerEmail = parsedCustomer.email || order.user?.email || "";
    const productIds = Array.from(new Set(order.items.map((i) => i.productId)));

    let reviewUserId = order.userId;
    if (!reviewUserId && customerEmail) {
      const user = await prisma.user.findUnique({
        where: { email: customerEmail.toLowerCase() },
        select: { id: true },
      });
      if (user) reviewUserId = user.id;
    }

    const reviews =
      reviewUserId && productIds.length > 0
        ? await prisma.review.findMany({
            where: {
              userId: reviewUserId,
              productId: { in: productIds },
            },
            include: {
              user: { select: { id: true, name: true, email: true } },
              product: { select: { id: true, name: true, imageUrl: true, images: true } },
            },
            orderBy: { createdAt: "desc" },
          })
        : [];

    return res.json({
      orderId: order.id,
      customerName: parsedCustomer.name || order.user?.name || "Customer",
      customerEmail,
      reviews,
    });
  } catch (error) {
    console.error("Error fetching order reviews:", error);
    return res.status(500).json({ error: "Failed to fetch order reviews" });
  }
});

// DELETE /api/orders/:id - Delete order (Admin only)
ordersRouter.delete("/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ error: "Invalid order ID" });
    }

    await prisma.order.delete({
      where: { id },
    });

    return res.json({ success: true, message: "Order deleted" });
  } catch (error) {
    console.error("Error deleting order:", error);
    return res.status(500).json({ error: "Failed to delete order" });
  }
});

