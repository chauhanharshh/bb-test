import crypto from "crypto";
import nodemailer from "nodemailer";
import { config } from "../config.js";
import prisma from "./prisma.js";
import { renderEmailTemplate } from "./email-templates.js";

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: config.smtp.user,
    pass: (config.smtp.pass || "").replace(/\s+/g, ""),
  },
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 15000,
});

async function logEmailToDb(data: {
  orderId?: number;
  template: string;
  subject: string;
  toEmail: string;
  status: "SENT" | "FAILED";
  errorMessage?: string;
}) {
  try {
    await prisma.emailLog.create({
      data: {
        orderId: data.orderId ?? null,
        template: data.template,
        subject: data.subject,
        toEmail: data.toEmail,
        status: data.status,
        errorMessage: data.errorMessage ?? null,
      },
    });
  } catch (err) {
    console.warn("Could not write EmailLog:", (err as Error)?.message);
  }
}

async function deliverAndLogEmail(params: {
  orderId: number;
  template: "OWNER_NEW_ORDER" | "CUSTOMER_APPROVED" | "CUSTOMER_REJECTED";
  to: string;
  fromName: string;
  subject: string;
  html: string;
  text?: string;
}) {
  const { orderId, template, to, fromName, subject, html, text } = params;
  let lastErr: any;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const info = await transporter.sendMail({
        from: `"${fromName}" <${config.smtp.user}>`,
        to,
        subject,
        html,
        ...(text ? { text } : {}),
      });

      await logEmailToDb({
        orderId,
        template,
        subject,
        toEmail: to,
        status: "SENT",
      });

      console.log(`[Email Sent: ${template}] Delivered to ${to} for Order #${orderId} (attempt ${attempt}). MessageId: ${info.messageId}`);
      return { success: true, messageId: info.messageId };
    } catch (err: any) {
      lastErr = err;
      console.warn(`[Email Attempt ${attempt} Failed: ${template}] To ${to}:`, err?.message || err);
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  }

  await logEmailToDb({
    orderId,
    template,
    subject,
    toEmail: to,
    status: "FAILED",
    errorMessage: lastErr?.message || String(lastErr),
  });
  console.error(`[Email Error: ${template}] Failed to send to ${to}:`, lastErr);
  return { success: false, error: lastErr };
}

export interface OrderItemEmailData {
  name: string;
  price: number;
  quantity: number;
  ageGroup?: string;
  imageUrl?: string | null;
}

export interface OrderEmailData {
  orderId: number;
  orderNo?: string | null;
  customerName?: string;
  customerEmail?: string;
  phone?: string;
  address?: string;
  paymentMethod?: string;
  total: number;
  subtotal?: number;
  couponCode?: string | null;
  couponDiscount?: number;
  items: OrderItemEmailData[];
}

export function resolveFullImageUrl(url?: string | null, baseUrl: string = config.frontendUrl): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${cleanBase}${cleanPath}`;
}

function buildItemsShowcaseHtml(items: OrderItemEmailData[], baseUrl: string, isRejected = false): string {
  const fallbackBg = isRejected ? "#fef2f2" : "#fce7f3";
  const fallbackBorder = isRejected ? "#fca5a5" : "#f472b6";
  const imgBorder = isRejected ? "#e5e7eb" : "#1c1917";
  const priceColor = isRejected ? "#111827" : "#ff2b75";

  return items
    .map((item) => {
      const fullImg = resolveFullImageUrl(item.imageUrl, baseUrl);
      return `
      <tr style="border-bottom: 1px solid #f3f4f6;">
        <td style="width: 76px; padding: 12px 10px; vertical-align: middle;">
          ${
            fullImg
              ? `<img src="${fullImg}" alt="${item.name}" width="64" height="64" style="width: 64px; height: 64px; object-fit: cover; border-radius: 8px; border: 1.5px solid ${imgBorder}; display: block;" />`
              : `<div style="width: 64px; height: 64px; border-radius: 8px; background-color: ${fallbackBg}; border: 1.5px solid ${fallbackBorder}; font-size: 26px; text-align: center; line-height: 64px;">👗</div>`
          }
        </td>
        <td style="padding: 12px 12px; vertical-align: middle;">
          <div style="font-family: Arial, sans-serif; font-size: 14px; font-weight: 700; color: #111827; text-transform: uppercase; line-height: 1.3;">
            ${item.name}
          </div>
          ${item.ageGroup ? `<div style="font-size: 12px; color: #4b5563; margin-top: 3px; font-weight: 600;">Size / Age: <span style="color: #ff2b75; font-weight: 800;">${item.ageGroup}</span></div>` : ""}
          <div style="font-size: 11.5px; color: #6b7280; margin-top: 3px;">
            Quantity: <strong>${item.quantity}</strong> &times; ₹${item.price}
          </div>
        </td>
        <td style="padding: 12px 10px; text-align: right; vertical-align: middle; white-space: nowrap;">
          <div style="font-family: Arial, sans-serif; font-size: 15px; font-weight: 800; color: ${priceColor};">
            ₹${item.price * item.quantity}
          </div>
        </td>
      </tr>
    `;
    })
    .join("");
}

function buildCouponRowsHtml(total: number, subtotal?: number, couponCode?: string | null, couponDiscount?: number): string {
  if (!couponDiscount || couponDiscount <= 0) return "";
  return `
    <tr>
      <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Subtotal:</td>
      <td style="padding: 4px 0; font-weight: 600;">₹${subtotal || total + couponDiscount}</td>
    </tr>
    <tr>
      <td style="padding: 4px 0; color: #ff2b75; font-weight: 600;">Coupon (${couponCode || "DISCOUNT"}):</td>
      <td style="padding: 4px 0; font-weight: 700; color: #ff2b75;">-₹${couponDiscount}</td>
    </tr>
  `;
}

/**
 * 1. OWNER_NEW_ORDER: Send order notification ONLY to store owner (BabyBloom) when an order is placed.
 */
export async function sendOrderNotificationEmail(order: OrderEmailData) {
  try {
    const orderNumber = order.orderNo || `#${order.orderId}`;
    const itemsHtml = order.items
      .map((item) => {
        const fullImg = resolveFullImageUrl(item.imageUrl, config.frontendUrl);
        return `
        <tr>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; width: 64px; vertical-align: middle;">
            ${
              fullImg
                ? `<img src="${fullImg}" alt="${item.name}" width="52" height="52" style="width: 52px; height: 52px; object-fit: cover; border-radius: 8px; border: 1px solid #e5e7eb; display: block;" />`
                : `<div style="width: 52px; height: 52px; border-radius: 8px; background-color: #ffeef3; border: 1px solid #fbcfe8; font-size: 20px; text-align: center; line-height: 52px;">👗</div>`
            }
          </td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; font-weight: 600; vertical-align: middle;">
            ${item.name} ${item.ageGroup ? `<span style="font-size: 12px; color: #6b7280; font-weight: normal;">(${item.ageGroup})</span>` : ""}
          </td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; text-align: center; vertical-align: middle;">${item.quantity}</td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; text-align: right; vertical-align: middle;">₹${item.price}</td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold; color: #ff2b75; vertical-align: middle;">₹${item.price * item.quantity}</td>
        </tr>
      `;
      })
      .join("");

    const couponSectionHtml =
      order.couponDiscount && order.couponDiscount > 0
        ? `
          <tr>
            <td colspan="4" style="padding: 8px 8px; text-align: right; font-size: 13px; color: #6b7280;">Subtotal:</td>
            <td style="padding: 8px 8px; text-align: right; font-weight: 600; font-size: 14px;">₹${order.subtotal || order.total + order.couponDiscount}</td>
          </tr>
          <tr>
            <td colspan="4" style="padding: 8px 8px; text-align: right; font-size: 13px; color: #ff2b75; font-weight: 600;">Coupon (${order.couponCode || "DISCOUNT"}):</td>
            <td style="padding: 8px 8px; text-align: right; font-weight: bold; font-size: 14px; color: #ff2b75;">-₹${order.couponDiscount}</td>
          </tr>
        `
        : "";

    const rendered = await renderEmailTemplate("OWNER_NEW_ORDER", {
      storeName: "BabyBloom",
      orderNumber,
      customerName: order.customerName || "Customer",
      phone: order.phone || "N/A",
      customerEmail: order.customerEmail || "N/A",
      address: order.address || "N/A",
      paymentMethod: (order.paymentMethod || "COD").toUpperCase(),
      itemsHtml,
      couponSectionHtml,
      total: order.total,
    });

    return await deliverAndLogEmail({
      orderId: order.orderId,
      template: "OWNER_NEW_ORDER",
      to: config.smtp.user,
      fromName: "BabyBloom Store",
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  } catch (err) {
    console.error("Failed to send order email:", err);
    return { success: false, error: err };
  }
}

export interface SendOrderApprovedCustomerPayload {
  orderId: number;
  orderNo?: string | null;
  invoiceNumber?: string;
  customerName: string;
  customerEmail: string;
  phone?: string;
  address?: string;
  paymentMethod?: string;
  total: number;
  subtotal?: number;
  couponCode?: string | null;
  couponDiscount?: number;
  items: OrderItemEmailData[];
  baseUrl?: string;
  storeName?: string;
  storePhone?: string;
  storeEmail?: string;
  whatsappNumber?: string;
  invoice?: any;
}

/**
 * 2. CUSTOMER_APPROVED: Send order confirmation & details to CUSTOMER when admin approves.
 */
export async function sendOrderApprovedEmailToCustomer(payload: SendOrderApprovedCustomerPayload) {
  const {
    orderId,
    orderNo,
    invoiceNumber,
    customerName,
    customerEmail,
    phone = "Not provided",
    address = "Not provided",
    paymentMethod = "COD",
    total,
    subtotal,
    couponCode,
    couponDiscount,
    items,
    baseUrl = config.frontendUrl,
    storeName = "BabyBloom",
    storePhone = "+91 95200 42719",
    storeEmail = config.smtp.user,
    whatsappNumber = "919520042719",
  } = payload;

  const trimmedEmail = customerEmail?.trim();
  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    return { success: false, reason: "no_customer_email" };
  }

  const orderNumber = orderNo || `#${orderId}`;
  const invDisplayNumber = invoiceNumber
    ? invoiceNumber.startsWith("#")
      ? invoiceNumber
      : `#${invoiceNumber}`
    : `#BB-INV-${orderId}`;

  const whatsappUrl = `https://wa.me/${whatsappNumber.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
    `Hi ${storeName}, I have a query regarding my approved Order ${orderNumber}.`
  )}`;

  const reviewSecret = process.env.REVIEW_TOKEN_SECRET || "babybloom-order-review-secret-2026";
  const reviewKey = crypto.createHash("sha256").update(reviewSecret).digest();
  const reviewIv = crypto.randomBytes(8);
  const reviewMask = crypto.createHmac("sha256", reviewKey).update(reviewIv).digest();
  const reviewIdBuf = Buffer.alloc(4);
  reviewIdBuf.writeUInt32BE(orderId >>> 0, 0);
  const reviewEncBuf = Buffer.alloc(4);
  for (let i = 0; i < 4; i++) {
    reviewEncBuf[i] = reviewIdBuf[i] ^ reviewMask[i];
  }
  const reviewTag = crypto
    .createHmac("sha256", reviewKey)
    .update(Buffer.concat([reviewIv, reviewEncBuf]))
    .digest()
    .subarray(0, 10);
  const reviewCode = Buffer.concat([reviewIv, reviewEncBuf, reviewTag]).toString("base64url");
  const reviewUrl = `${baseUrl.replace(/\/+$/, "")}/review-order/${reviewCode}`;

  const rendered = await renderEmailTemplate("CUSTOMER_APPROVED", {
    storeName,
    storePhone,
    storeEmail,
    orderNumber,
    customerName,
    phone,
    address,
    paymentMethod: paymentMethod.toUpperCase(),
    itemCount: items.length,
    itemsShowcaseHtml: buildItemsShowcaseHtml(items, baseUrl, false),
    couponRowsHtml: buildCouponRowsHtml(total, subtotal, couponCode, couponDiscount),
    total,
    invoiceNumber: invDisplayNumber,
    whatsappUrl,
    reviewUrl,
    shopUrl: `${baseUrl}/shop`,
  });

  return await deliverAndLogEmail({
    orderId,
    template: "CUSTOMER_APPROVED",
    to: trimmedEmail,
    fromName: storeName,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });
}

export interface SendOrderRejectedCustomerPayload {
  orderId: number;
  orderNo?: string | null;
  customerName: string;
  customerEmail: string;
  phone?: string;
  address?: string;
  paymentMethod?: string;
  total: number;
  subtotal?: number;
  couponCode?: string | null;
  couponDiscount?: number;
  items: OrderItemEmailData[];
  baseUrl?: string;
  storeName?: string;
  storePhone?: string;
  storeEmail?: string;
  whatsappNumber?: string;
}

/**
 * 3. CUSTOMER_REJECTED: Send order rejection & details to CUSTOMER when admin rejects.
 */
export async function sendOrderRejectedEmailToCustomer(payload: SendOrderRejectedCustomerPayload) {
  const {
    orderId,
    orderNo,
    customerName,
    customerEmail,
    phone = "Not provided",
    address = "Not provided",
    paymentMethod = "COD",
    total,
    subtotal,
    couponCode,
    couponDiscount,
    items,
    baseUrl = config.frontendUrl,
    storeName = "BabyBloom",
    storePhone = "+91 95200 42719",
    storeEmail = config.smtp.user,
    whatsappNumber = "919520042719",
  } = payload;

  const trimmedEmail = customerEmail?.trim();
  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    return { success: false, reason: "no_customer_email" };
  }

  const orderNumber = orderNo || `#${orderId}`;
  const whatsappUrl = `https://wa.me/${whatsappNumber.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
    `Hi ${storeName}, I received an update that my Order ${orderNumber} was rejected. Could you please help?`
  )}`;

  const rendered = await renderEmailTemplate("CUSTOMER_REJECTED", {
    storeName,
    storePhone,
    storeEmail,
    orderNumber,
    customerName,
    phone,
    address,
    paymentMethod: paymentMethod.toUpperCase(),
    itemCount: items.length,
    itemsShowcaseHtml: buildItemsShowcaseHtml(items, baseUrl, true),
    couponRowsHtml: buildCouponRowsHtml(total, subtotal, couponCode, couponDiscount),
    total,
    whatsappUrl,
    shopUrl: `${baseUrl}/shop`,
  });

  return await deliverAndLogEmail({
    orderId,
    template: "CUSTOMER_REJECTED",
    to: trimmedEmail,
    fromName: storeName,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });
}
