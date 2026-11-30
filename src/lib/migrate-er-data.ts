import prisma from "./prisma.js";
import { ensureDefaultEmailTemplates } from "./email-templates.js";

/**
 * Safely and idempotently backfills existing production data into the
 * ER diagram tables (Role, Admin, User, Address, ProductVariant, ProductImage,
 * Coupon) and populates the new ER columns on Product, Order, OrderItem, Invoice.
 *
 * This function NEVER deletes or overwrites existing records destructively.
 */
export async function backfillERData(): Promise<{
  success: boolean;
  stats: Record<string, number>;
}> {
  const stats = {
    rolesEnsured: 0,
    adminsEnsured: 0,
    productsUpdated: 0,
    variantsCreated: 0,
    imagesCreated: 0,
    couponsSynced: 0,
    usersCreated: 0,
    addressesCreated: 0,
    ordersUpdated: 0,
    orderItemsUpdated: 0,
    invoicesUpdated: 0,
  };

  try {
    // 1. Ensure Roles (CUSTOMER, ADMIN)
    const customerRole = await prisma.role.upsert({
      where: { roleName: "CUSTOMER" },
      update: {},
      create: { roleName: "CUSTOMER" },
    });
    await prisma.role.upsert({
      where: { roleName: "ADMIN" },
      update: {},
      create: { roleName: "ADMIN" },
    });
    stats.rolesEnsured = 2;

    // 2. Ensure Primary Admin from StoreProfile / AdminCredential
    const storeProfile = await prisma.storeProfile.findFirst();
    const adminEmail = storeProfile?.email?.trim() || "babybloom.bb2024@gmail.com";
    const adminName = storeProfile?.ownerName?.trim() || "Baby Bloom Admin";

    const primaryAdmin = await prisma.admin.upsert({
      where: { email: adminEmail },
      update: {},
      create: {
        name: adminName,
        email: adminEmail,
      },
    });
    stats.adminsEnsured = 1;

    // 3. Backfill Categories -> Products, Variants & ProductImages
    const categories = await prisma.category.findMany();
    const categoryMap = new Map<string, number>();
    for (const cat of categories) {
      categoryMap.set(cat.name.trim().toLowerCase(), cat.id);
    }

    const products = await prisma.product.findMany({
      include: {
        variants: {
          include: { images: true },
        },
      },
    });

    for (const prod of products) {
      const updates: any = {};
      if (prod.basePrice === null || prod.basePrice === undefined) {
        updates.basePrice = prod.price;
      }
      if (!prod.categoryId && prod.category) {
        const matchedCatId = categoryMap.get(prod.category.trim().toLowerCase());
        if (matchedCatId) {
          updates.categoryId = matchedCatId;
        }
      }
      if (!prod.adminId) {
        updates.adminId = primaryAdmin.id;
      }
      if (prod.gstRate === null || prod.gstRate === undefined) {
        updates.gstRate = prod.price <= 1000 ? 5 : 12;
      }

      if (Object.keys(updates).length > 0) {
        await prisma.product.update({
          where: { id: prod.id },
          data: updates,
        });
        stats.productsUpdated++;
      }

      // Create ProductVariants if none exist yet
      let productVariants = prod.variants;
      if (productVariants.length === 0) {
        const rawSizes =
          prod.sizes && prod.sizes.length > 0
            ? prod.sizes
            : prod.ageGroups && prod.ageGroups.length > 0
            ? prod.ageGroups
            : [prod.ageGroup || "Standard"];

        const uniqueSizes = Array.from(
          new Set(rawSizes.map((s) => String(s).trim()).filter(Boolean))
        );
        if (uniqueSizes.length === 0) uniqueSizes.push("Standard");

        const createdVariants = [];
        for (const sz of uniqueSizes) {
          const skuSlug = sz.replace(/[^a-zA-Z0-9]+/g, "").toUpperCase().slice(0, 10) || "STD";
          const v = await prisma.productVariant.create({
            data: {
              productId: prod.id,
              sku: `BB-${prod.id}-${skuSlug}`,
              size: sz,
              price: prod.price,
              stock: prod.stock,
            },
            include: { images: true },
          });
          createdVariants.push(v);
          stats.variantsCreated++;
        }
        productVariants = createdVariants;
      }

      // Create ProductImages on the primary variant if none exist
      const primaryVariant = productVariants[0];
      const hasAnyImages = productVariants.some((v) => v.images && v.images.length > 0);
      if (primaryVariant && !hasAnyImages) {
        const imageList =
          prod.images && prod.images.length > 0
            ? prod.images
            : prod.imageUrl
            ? [prod.imageUrl]
            : [];
        const uniqueImages = Array.from(new Set(imageList.filter(Boolean)));

        for (let idx = 0; idx < uniqueImages.length; idx++) {
          await prisma.productImage.create({
            data: {
              productId: prod.id,
              variantId: primaryVariant.id,
              imageUrl: uniqueImages[idx],
              isPrimary: idx === 0,
              sortOrder: idx,
            },
          });
          stats.imagesCreated++;
        }
      }
    }

    // 4. Sync Offers with couponCode -> Coupon table
    const offersWithCoupon = await prisma.offer.findMany({
      where: {
        couponCode: { not: null },
      },
    });

    for (const offer of offersWithCoupon) {
      const cleanCode = offer.couponCode?.trim().toUpperCase();
      if (!cleanCode) continue;

      await prisma.coupon.upsert({
        where: { code: cleanCode },
        update: {
          discountValue: offer.discountPercent,
          isActive: offer.isActive,
        },
        create: {
          code: cleanCode,
          discountType: "PERCENTAGE",
          discountValue: offer.discountPercent,
          isActive: offer.isActive,
        },
      });
      stats.couponsSynced++;
    }

    // 5. Backfill Users, Addresses, Orders & OrderItems
    const orders = await prisma.order.findMany({
      include: { items: true },
    });

    for (const order of orders) {
      let parsed: any = {};
      try {
        if (order.customerName && order.customerName.trim().startsWith("{")) {
          parsed = JSON.parse(order.customerName);
        } else {
          parsed = { name: order.customerName };
        }
      } catch {
        parsed = { name: order.customerName };
      }

      const custName = String(parsed.name || "Customer").trim();
      const custEmail = String(parsed.email || "").trim().toLowerCase();
      const custPhone = String(parsed.phone || "").trim();
      const custAddress = String(parsed.address || "").trim();

      let linkedUserId = order.userId;

      if (!linkedUserId && (custEmail || custPhone)) {
        const lookupEmail =
          custEmail || `guest_${custPhone.replace(/[^0-9]/g, "")}@babybloom.local`;

        let user = await prisma.user.findUnique({
          where: { email: lookupEmail },
        });

        if (!user) {
          user = await prisma.user.create({
            data: {
              name: custName,
              email: lookupEmail,
              password: "GUEST_ACCOUNT_NO_PASSWORD",
              phone: custPhone || null,
              roleId: customerRole.id,
            },
          });
          stats.usersCreated++;
        }

        linkedUserId = user.id;

        if (custAddress) {
          const existingAddrCount = await prisma.address.count({
            where: { userId: user.id },
          });
          if (existingAddrCount === 0) {
            await prisma.address.create({
              data: {
                userId: user.id,
                fullName: custName,
                address: custAddress,
                city: "",
                state: "",
                pincode: "",
                type: "HOME",
              },
            });
            stats.addressesCreated++;
          }
        }
      }

      const orderUpdates: any = {};
      if (!order.orderNo) {
        orderUpdates.orderNo = `BB-ORD-${String(order.id).padStart(4, "0")}`;
      }
      if (order.totalAmount === null || order.totalAmount === undefined) {
        orderUpdates.totalAmount = order.total;
      }
      if (order.subtotal === null || order.subtotal === undefined) {
        orderUpdates.subtotal = parsed.subtotal ?? order.total;
      }
      if (!order.discountAmount && parsed.couponDiscount) {
        orderUpdates.discountAmount = parsed.couponDiscount;
      }
      if (!order.userId && linkedUserId) {
        orderUpdates.userId = linkedUserId;
      }

      if (Object.keys(orderUpdates).length > 0) {
        await prisma.order.update({
          where: { id: order.id },
          data: orderUpdates,
        });
        stats.ordersUpdated++;
      }

      // Update OrderItems with variantId and subtotal
      for (const item of order.items) {
        const itemUpdates: any = {};
        if (item.subtotal === null || item.subtotal === undefined) {
          itemUpdates.subtotal = Number((item.price * item.quantity).toFixed(2));
        }
        if (!item.variantId) {
          const prodVariants = await prisma.productVariant.findMany({
            where: { productId: item.productId },
          });
          if (prodVariants.length > 0) {
            const exactMatch = prodVariants.find(
              (v) => v.size.trim().toLowerCase() === item.ageGroup.trim().toLowerCase()
            );
            itemUpdates.variantId = exactMatch ? exactMatch.id : prodVariants[0].id;
          }
        }
        if (Object.keys(itemUpdates).length > 0) {
          await prisma.orderItem.update({
            where: { id: item.id },
            data: itemUpdates,
          });
          stats.orderItemsUpdated++;
        }
      }
    }

    // 6. Link Invoices to Primary Admin
    const updatedInvoices = await prisma.invoice.updateMany({
      where: { adminId: null },
      data: { adminId: primaryAdmin.id },
    });
    stats.invoicesUpdated = updatedInvoices.count;

    // 7. Ensure 3 Default Email Templates exist in EmailTemplate table
    await ensureDefaultEmailTemplates();

    console.log("✅ ER Data Backfill completed safely:", stats);
    return { success: true, stats };
  } catch (error) {
    console.error("⚠️ ER Data Backfill skipped or encountered an error:", error);
    return { success: false, stats };
  }
}
