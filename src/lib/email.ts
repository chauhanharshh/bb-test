import nodemailer from "nodemailer";
import { config } from "../config.js";
import prisma from "./prisma.js";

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

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: config.smtp.user,
    pass: config.smtp.pass,
  },
});

export interface OrderItemEmailData {
  name: string;
  price: number;
  quantity: number;
  ageGroup?: string;
  imageUrl?: string | null;
}

export interface OrderEmailData {
  orderId: number;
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

/**
 * Send order notification ONLY to store owner (BabyBloom) when an order is placed.
 * Customers do NOT receive this email at checkout.
 */
export async function sendOrderNotificationEmail(order: OrderEmailData) {
  try {
    const itemsHtml = order.items
      .map(
        (item) => `
        <tr>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; font-weight: 600;">
            ${item.name} ${item.ageGroup ? `<span style="font-size: 12px; color: #6b7280; font-weight: normal;">(${item.ageGroup})</span>` : ""}
          </td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; text-align: center;">${item.quantity}</td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; text-align: right;">₹${item.price}</td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold; color: #ff2b75;">₹${item.price * item.quantity}</td>
        </tr>
      `
      )
      .join("");

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 12px; background-color: #ffffff;">
        <div style="background: linear-gradient(135deg, #ff2b75 0%, #ff528f 100%); padding: 20px; border-radius: 10px; text-align: center; color: #ffffff; margin-bottom: 20px;">
          <h2 style="margin: 0; font-size: 24px;">🌸 Babybloom</h2>
          <p style="margin: 6px 0 0; font-size: 14px; opacity: 0.95;">🛍️ New Order Received! (Order #${order.orderId})</p>
        </div>
        
        <div style="background-color: #f9f9f9; padding: 16px; border-radius: 8px; margin: 20px 0; border: 1px solid #f0f0f0;">
          <h3 style="margin-top: 0; color: #111827; font-size: 15px; text-transform: uppercase;">Customer Details:</h3>
          <p style="margin: 4px 0;"><strong>Name:</strong> ${order.customerName || "N/A"}</p>
          <p style="margin: 4px 0;"><strong>Phone:</strong> ${order.phone || "N/A"}</p>
          <p style="margin: 4px 0;"><strong>Email:</strong> ${order.customerEmail || "N/A"}</p>
          <p style="margin: 4px 0;"><strong>Address:</strong> ${order.address || "N/A"}</p>
          <p style="margin: 4px 0;"><strong>Payment Method:</strong> <span style="color: #10b981; font-weight: bold;">${(order.paymentMethod || "COD").toUpperCase()}</span></p>
        </div>

        <h3 style="color: #111827; font-size: 15px; text-transform: uppercase;">Order Summary:</h3>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
          <thead>
            <tr style="background-color: #ffeef3;">
              <th style="padding: 10px 8px; text-align: left; font-size: 13px;">Item</th>
              <th style="padding: 10px 8px; text-align: center; font-size: 13px;">Qty</th>
              <th style="padding: 10px 8px; text-align: right; font-size: 13px;">Price</th>
              <th style="padding: 10px 8px; text-align: right; font-size: 13px;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
          <tfoot>
            ${
              order.couponDiscount && order.couponDiscount > 0
                ? `
                <tr>
                  <td colspan="3" style="padding: 8px 8px; text-align: right; font-size: 13px; color: #6b7280;">Subtotal:</td>
                  <td style="padding: 8px 8px; text-align: right; font-weight: 600; font-size: 14px;">₹${order.subtotal || (order.total + order.couponDiscount)}</td>
                </tr>
                <tr>
                  <td colspan="3" style="padding: 8px 8px; text-align: right; font-size: 13px; color: #ff2b75; font-weight: 600;">Coupon (${order.couponCode || "DISCOUNT"}):</td>
                  <td style="padding: 8px 8px; text-align: right; font-weight: bold; font-size: 14px; color: #ff2b75;">-₹${order.couponDiscount}</td>
                </tr>
                `
                : ""
            }
            <tr>
              <td colspan="3" style="padding: 14px 8px; text-align: right; font-weight: bold; font-size: 15px; border-top: 1px solid #e5e7eb;">Grand Total:</td>
              <td style="padding: 14px 8px; text-align: right; font-weight: 800; font-size: 18px; color: #ff2b75; border-top: 1px solid #e5e7eb;">₹${order.total}</td>
            </tr>
          </tfoot>
        </table>

        <div style="text-align: center; padding-top: 10px; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6;">
          Babybloom Kids Fashion Store · Automated Store Owner Alert
        </div>
      </div>
    `;

    const subject = `🚨 New Order #${order.orderId} from ${order.customerName || "Customer"} - ₹${order.total}`;
    // Send strictly to store owner ONLY
    try {
      await transporter.sendMail({
        from: `"BabyBloom Store" <${config.smtp.user}>`,
        to: config.smtp.user,
        subject,
        html: emailHtml,
      });

      await logEmailToDb({
        orderId: order.orderId,
        template: "OWNER_NEW_ORDER",
        subject,
        toEmail: config.smtp.user,
        status: "SENT",
      });
    } catch (sendErr: any) {
      await logEmailToDb({
        orderId: order.orderId,
        template: "OWNER_NEW_ORDER",
        subject,
        toEmail: config.smtp.user,
        status: "FAILED",
        errorMessage: sendErr?.message || String(sendErr),
      });
      throw sendErr;
    }

    console.log(`[Store Owner Alert Sent] New order notification for #${order.orderId} sent to ${config.smtp.user}`);
    return { success: true };
  } catch (err) {
    console.error("Failed to send order email:", err);
    return { success: false, error: err };
  }
}

export interface SendOrderApprovedCustomerPayload {
  orderId: number;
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
 * Send order approved notification to the CUSTOMER when an admin approves their order.
 * Includes product photos for all items in the order.
 */
export async function sendOrderApprovedEmailToCustomer(payload: SendOrderApprovedCustomerPayload) {
  const {
    orderId,
    invoiceNumber,
    customerName,
    customerEmail,
    phone = "Not provided",
    address = "Not provided",
    paymentMethod = "COD",
    total,
    items,
    baseUrl = config.frontendUrl,
    storeName = "BabyBloom",
    storePhone = "+91 95200 42719",
    storeEmail = config.smtp.user,
    whatsappNumber = "919520042719",
  } = payload;

  const trimmedEmail = customerEmail?.trim();
  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    console.warn(`[Customer Approval Email Skipped] Order #${orderId} has no valid customer email.`);
    return { success: false, reason: "no_customer_email" };
  }

  const invDisplayNumber = invoiceNumber ? (invoiceNumber.startsWith("#") ? invoiceNumber : `#${invoiceNumber}`) : `#BB-INV-${orderId}`;

  const itemsShowcaseHtml = items
    .map((item) => {
      const fullImg = resolveFullImageUrl(item.imageUrl, baseUrl);
      return `
      <tr style="border-bottom: 1px solid #f3f4f6;">
        <td style="width: 76px; padding: 12px 10px; vertical-align: middle;">
          ${
            fullImg
              ? `<img src="${fullImg}" alt="${item.name}" width="64" height="64" style="width: 64px; height: 64px; object-fit: cover; border-radius: 8px; border: 1.5px solid #1c1917; display: block;" />`
              : `<div style="width: 64px; height: 64px; border-radius: 8px; background-color: #fce7f3; border: 1.5px solid #f472b6; font-size: 26px; text-align: center; line-height: 64px;">👗</div>`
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
          <div style="font-family: Arial, sans-serif; font-size: 15px; font-weight: 800; color: #ff2b75;">
            ₹${item.price * item.quantity}
          </div>
        </td>
      </tr>
    `;
    })
    .join("");

  const whatsappUrl = `https://wa.me/${whatsappNumber.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
    `Hi ${storeName}, I have a query regarding my approved Order #${orderId}.`
  )}`;

  const emailHtml = `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Order #${orderId} Approved</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #ebe4d8; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1c1917;">
    <div style="max-width: 650px; margin: 20px auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); border: 1.5px solid #1c1917;">

      <!-- Approval Greeting Header -->
      <div style="background: linear-gradient(135deg, #111827 0%, #1f2937 100%); padding: 26px 24px; text-align: center; color: #ffffff;">
        <span style="background-color: #10b981; color: #ffffff; padding: 4px 14px; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">
          Order Approved
        </span>
        <h1 style="margin: 12px 0 6px; font-size: 22px; font-weight: 800; color: #ffffff;">
          Aapka Order #${orderId} Approve Ho Gaya Hai! 🎉
        </h1>
        <p style="margin: 0; color: #e5e7eb; font-size: 13px;">
          Hi <strong>${customerName}</strong>, your order has been verified and confirmed by BabyBloom.
        </p>
      </div>

      <!-- ORDERED ITEMS PRODUCT SHOWCASE WITH IMAGES -->
      <div style="padding: 24px; background-color: #ffffff; border-bottom: 1.5px solid #1c1917;">
        <div style="font-size: 13px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.8px; margin-bottom: 14px; border-bottom: 1px solid #f3f4f6; padding-bottom: 8px;">
          <span style="background-color: #ffeef3; color: #ff2b75; padding: 4px 10px; border-radius: 6px; margin-right: 8px; font-size: 12px; font-weight: 800;">ORDERED ITEMS (${items.length})</span>
          <span>Product Photos &amp; Selected Details:</span>
        </div>
        <table style="width: 100%; border-collapse: collapse;">
          <tbody>
            ${itemsShowcaseHtml}
          </tbody>
        </table>
      </div>

      <!-- Customer & Shipping Summary -->
      <div style="padding: 22px 24px; background-color: #f9fafb; border-bottom: 1.5px solid #1c1917;">
        <h3 style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #111827; text-transform: uppercase; letter-spacing: 0.5px;">
          📍 Delivery &amp; Payment Details
        </h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #374151;">
          <tr>
            <td style="padding: 4px 0; width: 130px; color: #6b7280; font-weight: 600;">Customer Name:</td>
            <td style="padding: 4px 0; font-weight: bold; color: #111827;">${customerName}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Phone:</td>
            <td style="padding: 4px 0; font-weight: 600;">${phone}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600; vertical-align: top;">Delivery Address:</td>
            <td style="padding: 4px 0; line-height: 1.4;">${address}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Payment Method:</td>
            <td style="padding: 4px 0; font-weight: bold; color: #10b981;">${paymentMethod.toUpperCase()}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Total Amount:</td>
            <td style="padding: 4px 0; font-weight: 800; color: #ff2b75; font-size: 16px;">₹${total}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Invoice Reference:</td>
            <td style="padding: 4px 0; font-weight: 700; color: #111827;">${invDisplayNumber}</td>
          </tr>
        </table>
      </div>

      <!-- Action Buttons -->
      <div style="padding: 20px 24px; text-align: center; background-color: #ffffff;">
        <a href="${whatsappUrl}" style="background-color: #25D366; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
          💬 Chat on WhatsApp with BabyBloom
        </a>
        <a href="${baseUrl}/shop" style="background-color: #111827; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
          Visit Store
        </a>
      </div>

      <!-- Footer -->
      <div style="background-color: #f9fafb; padding: 16px 24px; text-align: center; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6;">
        <p style="margin: 0 0 4px;"><strong>${storeName} Kids Fashion Store</strong> · Haridwar, Uttarakhand</p>
        <p style="margin: 0;">For any questions, contact us at ${storePhone} or ${storeEmail}</p>
      </div>

    </div>
  </body>
  </html>
  `;

  const subject = `🎉 Order #${orderId} Approved | ${storeName}`;
  try {
    const info = await transporter.sendMail({
      from: `"${storeName}" <${config.smtp.user}>`,
      to: trimmedEmail,
      subject,
      html: emailHtml,
    });

    await logEmailToDb({
      orderId,
      template: "CUSTOMER_APPROVED",
      subject,
      toEmail: trimmedEmail,
      status: "SENT",
    });

    console.log(`[Customer Approval Email Sent] Delivered to ${trimmedEmail} for Order #${orderId}. MessageId: ${info.messageId}`);
    return { success: true, messageId: info.messageId };
  } catch (err: any) {
    await logEmailToDb({
      orderId,
      template: "CUSTOMER_APPROVED",
      subject,
      toEmail: trimmedEmail,
      status: "FAILED",
      errorMessage: err?.message || String(err),
    });
    console.error(`[Customer Approval Email Error] Failed to send approval email to ${trimmedEmail}:`, err);
    return { success: false, error: err };
  }
}

export interface SendOrderRejectedCustomerPayload {
  orderId: number;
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
 * Send order rejected notification to the CUSTOMER when an admin rejects their order.
 * Includes full order details and product photos.
 */
export async function sendOrderRejectedEmailToCustomer(payload: SendOrderRejectedCustomerPayload) {
  const {
    orderId,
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
    console.warn(`[Customer Rejection Email Skipped] Order #${orderId} has no valid customer email.`);
    return { success: false, reason: "no_customer_email" };
  }

  const itemsShowcaseHtml = items
    .map((item) => {
      const fullImg = resolveFullImageUrl(item.imageUrl, baseUrl);
      return `
      <tr style="border-bottom: 1px solid #f3f4f6;">
        <td style="width: 76px; padding: 12px 10px; vertical-align: middle;">
          ${
            fullImg
              ? `<img src="${fullImg}" alt="${item.name}" width="64" height="64" style="width: 64px; height: 64px; object-fit: cover; border-radius: 8px; border: 1.5px solid #e5e7eb; display: block;" />`
              : `<div style="width: 64px; height: 64px; border-radius: 8px; background-color: #fef2f2; border: 1.5px solid #fca5a5; font-size: 26px; text-align: center; line-height: 64px;">👗</div>`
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
          <div style="font-family: Arial, sans-serif; font-size: 15px; font-weight: 800; color: #111827;">
            ₹${item.price * item.quantity}
          </div>
        </td>
      </tr>
    `;
    })
    .join("");

  const whatsappUrl = `https://wa.me/${whatsappNumber.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
    `Hi ${storeName}, I received an update that my Order #${orderId} was rejected. Could you please help?`
  )}`;

  const emailHtml = `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Order #${orderId} Rejected</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #ebe4d8; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1c1917;">
    <div style="max-width: 650px; margin: 20px auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); border: 1.5px solid #1c1917;">

      <!-- Rejection Greeting Header -->
      <div style="background: linear-gradient(135deg, #111827 0%, #1f2937 100%); padding: 26px 24px; text-align: center; color: #ffffff;">
        <span style="background-color: #ef4444; color: #ffffff; padding: 4px 14px; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">
          Order Rejected
        </span>
        <h1 style="margin: 12px 0 6px; font-size: 22px; font-weight: 800; color: #ffffff;">
          Your Order #${orderId} Was Rejected
        </h1>
        <p style="margin: 0; color: #e5e7eb; font-size: 13px;">
          Hi <strong>${customerName}</strong>, unfortunately your order could not be fulfilled and has been rejected by ${storeName}.
        </p>
      </div>

      <!-- ORDERED ITEMS PRODUCT SHOWCASE WITH IMAGES -->
      <div style="padding: 24px; background-color: #ffffff; border-bottom: 1.5px solid #1c1917;">
        <div style="font-size: 13px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.8px; margin-bottom: 14px; border-bottom: 1px solid #f3f4f6; padding-bottom: 8px;">
          <span style="background-color: #fef2f2; color: #dc2626; padding: 4px 10px; border-radius: 6px; margin-right: 8px; font-size: 12px; font-weight: 800;">ORDER ITEMS (${items.length})</span>
          <span>Order Details:</span>
        </div>
        <table style="width: 100%; border-collapse: collapse;">
          <tbody>
            ${itemsShowcaseHtml}
          </tbody>
        </table>
      </div>

      <!-- Customer & Order Summary -->
      <div style="padding: 22px 24px; background-color: #f9fafb; border-bottom: 1.5px solid #1c1917;">
        <h3 style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #111827; text-transform: uppercase; letter-spacing: 0.5px;">
          📍 Order &amp; Delivery Summary
        </h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #374151;">
          <tr>
            <td style="padding: 4px 0; width: 130px; color: #6b7280; font-weight: 600;">Customer Name:</td>
            <td style="padding: 4px 0; font-weight: bold; color: #111827;">${customerName}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Phone:</td>
            <td style="padding: 4px 0; font-weight: 600;">${phone}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600; vertical-align: top;">Delivery Address:</td>
            <td style="padding: 4px 0; line-height: 1.4;">${address}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Payment Method:</td>
            <td style="padding: 4px 0; font-weight: bold;">${paymentMethod.toUpperCase()}</td>
          </tr>
          ${
            couponDiscount && couponDiscount > 0
              ? `
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Subtotal:</td>
                <td style="padding: 4px 0; font-weight: 600;">₹${subtotal || total + couponDiscount}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #ff2b75; font-weight: 600;">Coupon (${couponCode || "DISCOUNT"}):</td>
                <td style="padding: 4px 0; font-weight: 700; color: #ff2b75;">-₹${couponDiscount}</td>
              </tr>
              `
              : ""
          }
          <tr>
            <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Order Total:</td>
            <td style="padding: 4px 0; font-weight: 800; color: #111827; font-size: 16px;">₹${total}</td>
          </tr>
        </table>
      </div>

      <!-- Action Buttons -->
      <div style="padding: 20px 24px; text-align: center; background-color: #ffffff;">
        <a href="${whatsappUrl}" style="background-color: #25D366; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
          💬 Contact Us on WhatsApp
        </a>
        <a href="${baseUrl}/shop" style="background-color: #111827; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
          Browse Other Products
        </a>
      </div>

      <!-- Footer -->
      <div style="background-color: #f9fafb; padding: 16px 24px; text-align: center; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6;">
        <p style="margin: 0 0 4px;"><strong>${storeName} Kids Fashion Store</strong> · Haridwar, Uttarakhand</p>
        <p style="margin: 0;">For any questions, contact us at ${storePhone} or ${storeEmail}</p>
      </div>

    </div>
  </body>
  </html>
  `;

  const subject = `❌ Order #${orderId} Rejected | ${storeName}`;
  try {
    const info = await transporter.sendMail({
      from: `"${storeName}" <${config.smtp.user}>`,
      to: trimmedEmail,
      subject,
      html: emailHtml,
    });

    await logEmailToDb({
      orderId,
      template: "CUSTOMER_REJECTED",
      subject,
      toEmail: trimmedEmail,
      status: "SENT",
    });

    console.log(`[Customer Rejection Email Sent] Delivered to ${trimmedEmail} for Order #${orderId}. MessageId: ${info.messageId}`);
    return { success: true, messageId: info.messageId };
  } catch (err: any) {
    await logEmailToDb({
      orderId,
      template: "CUSTOMER_REJECTED",
      subject,
      toEmail: trimmedEmail,
      status: "FAILED",
      errorMessage: err?.message || String(err),
    });
    console.error(`[Customer Rejection Email Error] Failed to send rejection email to ${trimmedEmail}:`, err);
    return { success: false, error: err };
  }
}
