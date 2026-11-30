import { Router, Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { requireAdminAuth } from "../lib/auth.js";
import { ensureDefaultEmailTemplates } from "../lib/email-templates.js";

export const emailsRouter = Router();

// GET /api/emails/templates - List all email templates (Admin only)
emailsRouter.get("/templates", requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    await ensureDefaultEmailTemplates();
    const templates = await prisma.emailTemplate.findMany({
      orderBy: { id: "asc" },
    });
    return res.json(templates);
  } catch (error) {
    console.error("Error fetching email templates:", error);
    return res.status(500).json({ error: "Failed to fetch email templates" });
  }
});

// PUT /api/emails/templates/:id - Update an email template (Admin only)
emailsRouter.put("/templates/:id", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid template ID" });

    const data: Record<string, unknown> = {};
    if (typeof req.body?.subject === "string") data.subject = req.body.subject.trim();
    if (typeof req.body?.templateHtml === "string") data.templateHtml = req.body.templateHtml;
    if (typeof req.body?.templateText === "string") data.templateText = req.body.templateText;
    if (req.body?.status !== undefined) data.status = Boolean(req.body.status);

    const updated = await prisma.emailTemplate.update({
      where: { id },
      data,
    });
    return res.json(updated);
  } catch (error) {
    console.error("Error updating email template:", error);
    return res.status(500).json({ error: "Failed to update email template" });
  }
});

// GET /api/emails/logs - View sent/failed email logs (Admin only)
emailsRouter.get("/logs", requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const orderId = req.query.orderId ? parseInt(String(req.query.orderId), 10) : undefined;
    const logs = await prisma.emailLog.findMany({
      where: orderId && !isNaN(orderId) ? { orderId } : undefined,
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: { sentAt: "desc" },
      take: 100,
    });
    return res.json(logs);
  } catch (error) {
    console.error("Error fetching email logs:", error);
    return res.status(500).json({ error: "Failed to fetch email logs" });
  }
});
