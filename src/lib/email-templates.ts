import prisma from "./prisma.js";

export interface DefaultEmailTemplateDef {
  name: "OWNER_NEW_ORDER" | "CUSTOMER_APPROVED" | "CUSTOMER_REJECTED";
  subject: string;
  type: string;
  templateHtml: string;
  templateText: string;
}

export const DEFAULT_EMAIL_TEMPLATES: DefaultEmailTemplateDef[] = [
  {
    name: "OWNER_NEW_ORDER",
    type: "ORDER",
    subject: "🚨 New Order {{orderNumber}} from {{customerName}} - ₹{{total}}",
    templateText:
      "New Order {{orderNumber}} received from {{customerName}} ({{phone}}, {{customerEmail}}). Address: {{address}}. Payment: {{paymentMethod}}. Total: ₹{{total}}.",
    templateHtml: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 12px; background-color: #ffffff;">
        <div style="background: linear-gradient(135deg, #ff2b75 0%, #ff528f 100%); padding: 20px; border-radius: 10px; text-align: center; color: #ffffff; margin-bottom: 20px;">
          <h2 style="margin: 0; font-size: 24px;">🌸 {{storeName}}</h2>
          <p style="margin: 6px 0 0; font-size: 14px; opacity: 0.95;">🛍️ New Order Received! (Order {{orderNumber}})</p>
        </div>

        <div style="background-color: #f9f9f9; padding: 16px; border-radius: 8px; margin: 20px 0; border: 1px solid #f0f0f0;">
          <h3 style="margin-top: 0; color: #111827; font-size: 15px; text-transform: uppercase;">Customer Details:</h3>
          <p style="margin: 4px 0;"><strong>Order No:</strong> {{orderNumber}}</p>
          <p style="margin: 4px 0;"><strong>Name:</strong> {{customerName}}</p>
          <p style="margin: 4px 0;"><strong>Phone:</strong> {{phone}}</p>
          <p style="margin: 4px 0;"><strong>Email:</strong> {{customerEmail}}</p>
          <p style="margin: 4px 0;"><strong>Address:</strong> {{address}}</p>
          <p style="margin: 4px 0;"><strong>Payment Method:</strong> <span style="color: #10b981; font-weight: bold;">{{paymentMethod}}</span></p>
        </div>

        <h3 style="color: #111827; font-size: 15px; text-transform: uppercase;">Order Summary:</h3>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
          <thead>
            <tr style="background-color: #ffeef3;">
              <th style="padding: 10px 8px; text-align: left; font-size: 13px; width: 64px;">Photo</th>
              <th style="padding: 10px 8px; text-align: left; font-size: 13px;">Item</th>
              <th style="padding: 10px 8px; text-align: center; font-size: 13px;">Qty</th>
              <th style="padding: 10px 8px; text-align: right; font-size: 13px;">Price</th>
              <th style="padding: 10px 8px; text-align: right; font-size: 13px;">Total</th>
            </tr>
          </thead>
          <tbody>
            {{itemsHtml}}
          </tbody>
          <tfoot>
            {{couponSectionHtml}}
            <tr>
              <td colspan="4" style="padding: 14px 8px; text-align: right; font-weight: bold; font-size: 15px; border-top: 1px solid #e5e7eb;">Grand Total:</td>
              <td style="padding: 14px 8px; text-align: right; font-weight: 800; font-size: 18px; color: #ff2b75; border-top: 1px solid #e5e7eb;">₹{{total}}</td>
            </tr>
          </tfoot>
        </table>

        <div style="text-align: center; padding-top: 10px; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6;">
          {{storeName}} Kids Fashion Store · Automated Store Owner Alert
        </div>
      </div>
    `,
  },
  {
    name: "CUSTOMER_APPROVED",
    type: "ORDER",
    subject: "🎉 Order {{orderNumber}} Confirmed & Approved | {{storeName}}",
    templateText:
      "Hi {{customerName}}, your Order {{orderNumber}} is confirmed & approved! Total: ₹{{total}}. Invoice: {{invoiceNumber}}. Delivery Address: {{address}}.",
    templateHtml: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Order {{orderNumber}} Approved</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #ebe4d8; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1c1917;">
        <div style="max-width: 650px; margin: 20px auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); border: 1.5px solid #1c1917;">

          <div style="background: linear-gradient(135deg, #111827 0%, #1f2937 100%); padding: 26px 24px; text-align: center; color: #ffffff;">
            <span style="background-color: #10b981; color: #ffffff; padding: 4px 14px; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">
              Order Confirmed &amp; Approved
            </span>
            <h1 style="margin: 12px 0 6px; font-size: 22px; font-weight: 800; color: #ffffff;">
              Your Order {{orderNumber}} Has Been Confirmed! 🎉
            </h1>
            <p style="margin: 0; color: #e5e7eb; font-size: 13px;">
              Hi <strong>{{customerName}}</strong>, your order ({{orderNumber}}) has been verified and approved by {{storeName}}.
            </p>
          </div>

          <div style="padding: 24px; background-color: #ffffff; border-bottom: 1.5px solid #1c1917;">
            <div style="font-size: 13px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.8px; margin-bottom: 14px; border-bottom: 1px solid #f3f4f6; padding-bottom: 8px;">
              <span style="background-color: #ffeef3; color: #ff2b75; padding: 4px 10px; border-radius: 6px; margin-right: 8px; font-size: 12px; font-weight: 800;">ORDERED ITEMS ({{itemCount}})</span>
              <span>Order Details &amp; Product Photos:</span>
            </div>
            <table style="width: 100%; border-collapse: collapse;">
              <tbody>
                {{itemsShowcaseHtml}}
              </tbody>
            </table>
          </div>

          <div style="padding: 22px 24px; background-color: #f9fafb; border-bottom: 1.5px solid #1c1917;">
            <h3 style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #111827; text-transform: uppercase; letter-spacing: 0.5px;">
              📍 Order &amp; Delivery Summary
            </h3>
            <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #374151;">
              <tr>
                <td style="padding: 4px 0; width: 140px; color: #6b7280; font-weight: 600;">Order Number:</td>
                <td style="padding: 4px 0; font-weight: bold; color: #111827;">{{orderNumber}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Customer Name:</td>
                <td style="padding: 4px 0; font-weight: bold; color: #111827;">{{customerName}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Phone:</td>
                <td style="padding: 4px 0; font-weight: 600;">{{phone}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600; vertical-align: top;">Delivery Address:</td>
                <td style="padding: 4px 0; line-height: 1.4;">{{address}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Payment Method:</td>
                <td style="padding: 4px 0; font-weight: bold; color: #10b981;">{{paymentMethod}}</td>
              </tr>
              {{couponRowsHtml}}
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Total Amount:</td>
                <td style="padding: 4px 0; font-weight: 800; color: #ff2b75; font-size: 16px;">₹{{total}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Invoice Reference:</td>
                <td style="padding: 4px 0; font-weight: 700; color: #111827;">{{invoiceNumber}}</td>
              </tr>
            </table>
          </div>

          <div style="padding: 20px 24px; text-align: center; background-color: #ffffff;">
            <div style="margin-bottom: 16px; padding: 14px 16px; background-color: #fff1f5; border: 1px solid #fbcfe8; border-radius: 10px;">
              <div style="font-size: 13px; font-weight: 800; color: #9d174d; margin-bottom: 4px;">
                Loved your {{storeName}} outfits? Share your feedback!
              </div>
              <div style="font-size: 11.5px; color: #6b7280; margin-bottom: 10px;">
                Rate and review the products from this order using your verified order link below.
              </div>
              <a href="{{reviewUrl}}" style="background-color: #ff2b75; color: #ffffff; text-decoration: none; padding: 11px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block;">
                ⭐ Rate &amp; Review Your Order
              </a>
            </div>
            <a href="{{whatsappUrl}}" style="background-color: #25D366; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
              💬 Chat on WhatsApp with {{storeName}}
            </a>
            <a href="{{shopUrl}}" style="background-color: #111827; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
              Visit Store
            </a>
          </div>

          <div style="background-color: #f9fafb; padding: 16px 24px; text-align: center; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6;">
            <p style="margin: 0 0 4px;"><strong>{{storeName}} Kids Fashion Store</strong> · Haridwar, Uttarakhand</p>
            <p style="margin: 0;">For any questions, contact us at {{storePhone}} or {{storeEmail}}</p>
          </div>
        </div>
      </body>
      </html>
    `,
  },
  {
    name: "CUSTOMER_REJECTED",
    type: "ORDER",
    subject: "❌ Order {{orderNumber}} Rejected | {{storeName}}",
    templateText:
      "Hi {{customerName}}, unfortunately your Order {{orderNumber}} (Total: ₹{{total}}) has been rejected by {{storeName}}. Please contact us on WhatsApp if you need any help.",
    templateHtml: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Order {{orderNumber}} Rejected</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #ebe4d8; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1c1917;">
        <div style="max-width: 650px; margin: 20px auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); border: 1.5px solid #1c1917;">

          <div style="background: linear-gradient(135deg, #111827 0%, #1f2937 100%); padding: 26px 24px; text-align: center; color: #ffffff;">
            <span style="background-color: #ef4444; color: #ffffff; padding: 4px 14px; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">
              Order Rejected
            </span>
            <h1 style="margin: 12px 0 6px; font-size: 22px; font-weight: 800; color: #ffffff;">
              Your Order {{orderNumber}} Was Rejected
            </h1>
            <p style="margin: 0; color: #e5e7eb; font-size: 13px;">
              Hi <strong>{{customerName}}</strong>, unfortunately your order ({{orderNumber}}) could not be fulfilled and has been rejected by {{storeName}}.
            </p>
          </div>

          <div style="padding: 24px; background-color: #ffffff; border-bottom: 1.5px solid #1c1917;">
            <div style="font-size: 13px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.8px; margin-bottom: 14px; border-bottom: 1px solid #f3f4f6; padding-bottom: 8px;">
              <span style="background-color: #fef2f2; color: #dc2626; padding: 4px 10px; border-radius: 6px; margin-right: 8px; font-size: 12px; font-weight: 800;">ORDER ITEMS ({{itemCount}})</span>
              <span>Order Details:</span>
            </div>
            <table style="width: 100%; border-collapse: collapse;">
              <tbody>
                {{itemsShowcaseHtml}}
              </tbody>
            </table>
          </div>

          <div style="padding: 22px 24px; background-color: #f9fafb; border-bottom: 1.5px solid #1c1917;">
            <h3 style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #111827; text-transform: uppercase; letter-spacing: 0.5px;">
              📍 Order &amp; Delivery Summary
            </h3>
            <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #374151;">
              <tr>
                <td style="padding: 4px 0; width: 140px; color: #6b7280; font-weight: 600;">Order Number:</td>
                <td style="padding: 4px 0; font-weight: bold; color: #111827;">{{orderNumber}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Customer Name:</td>
                <td style="padding: 4px 0; font-weight: bold; color: #111827;">{{customerName}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Phone:</td>
                <td style="padding: 4px 0; font-weight: 600;">{{phone}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600; vertical-align: top;">Delivery Address:</td>
                <td style="padding: 4px 0; line-height: 1.4;">{{address}}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Payment Method:</td>
                <td style="padding: 4px 0; font-weight: bold;">{{paymentMethod}}</td>
              </tr>
              {{couponRowsHtml}}
              <tr>
                <td style="padding: 4px 0; color: #6b7280; font-weight: 600;">Order Total:</td>
                <td style="padding: 4px 0; font-weight: 800; color: #111827; font-size: 16px;">₹{{total}}</td>
              </tr>
            </table>
          </div>

          <div style="padding: 20px 24px; text-align: center; background-color: #ffffff;">
            <a href="{{whatsappUrl}}" style="background-color: #25D366; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
              💬 Contact Us on WhatsApp
            </a>
            <a href="{{shopUrl}}" style="background-color: #111827; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
              Browse Other Products
            </a>
          </div>

          <div style="background-color: #f9fafb; padding: 16px 24px; text-align: center; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6;">
            <p style="margin: 0 0 4px;"><strong>{{storeName}} Kids Fashion Store</strong> · Haridwar, Uttarakhand</p>
            <p style="margin: 0;">For any questions, contact us at {{storePhone}} or {{storeEmail}}</p>
          </div>
        </div>
      </body>
      </html>
    `,
  },
];

let templatesEnsured = false;

/**
 * Ensures the 3 default EmailTemplate records exist in the database without
 * overwriting any custom edits made by an admin.
 */
export async function ensureDefaultEmailTemplates(): Promise<number> {
  let count = 0;
  for (const tpl of DEFAULT_EMAIL_TEMPLATES) {
    try {
      await prisma.emailTemplate.upsert({
        where: { name: tpl.name },
        update: {
          subject: tpl.subject,
          templateHtml: tpl.templateHtml.trim(),
          templateText: tpl.templateText.trim(),
        },
        create: {
          name: tpl.name,
          subject: tpl.subject,
          templateHtml: tpl.templateHtml.trim(),
          templateText: tpl.templateText.trim(),
          type: tpl.type,
          status: true,
        },
      });
      count++;
    } catch (err) {
      console.warn(`Could not ensure EmailTemplate ${tpl.name}:`, (err as Error)?.message);
    }
  }
  templatesEnsured = true;
  return count;
}

function interpolate(str: string, vars: Record<string, string | number>): string {
  return str.replace(/\{\{(\w+)\}\}/g, (_, key) =>
    vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : ""
  );
}

/**
 * Fetches an email template from the database `EmailTemplate` table (falling back
 * to built-in default if DB is unavailable) and interpolates {{variables}}.
 */
export async function renderEmailTemplate(
  name: DefaultEmailTemplateDef["name"],
  vars: Record<string, string | number>
): Promise<{ subject: string; html: string; text: string }> {
  if (!templatesEnsured) {
    await ensureDefaultEmailTemplates().catch(() => {});
  }

  let tpl: { subject: string; templateHtml: string; templateText?: string | null } | null = null;
  try {
    const dbTpl = await prisma.emailTemplate.findUnique({
      where: { name },
    });
    if (dbTpl && dbTpl.status) {
      tpl = dbTpl;
    }
  } catch {
    // Fallback to default
  }

  if (!tpl) {
    const fallback = DEFAULT_EMAIL_TEMPLATES.find((t) => t.name === name)!;
    tpl = {
      subject: fallback.subject,
      templateHtml: fallback.templateHtml,
      templateText: fallback.templateText,
    };
  }

  return {
    subject: interpolate(tpl.subject, vars),
    html: interpolate(tpl.templateHtml, vars),
    text: interpolate(tpl.templateText || "", vars),
  };
}
