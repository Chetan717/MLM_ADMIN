"use strict";
const { onCall, onRequest } = require("firebase-functions/v2/https");
const { onDocumentCreated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const { signed } = require("./model");
const token = defineSecret("WA_ACCESS_TOKEN"),
  appSecret = defineSecret("WA_APP_SECRET"),
  verification = defineSecret("WA_VERIFY_TOKEN");
const region = "asia-south1";
const trigger = (document) => ({ region, document, retry: true, maxInstances: 5 });
module.exports = (deps) => {
  const svc = require("./service")(deps);
  return {
    panelWhatsApp: onCall({ region, cors: true, secrets: [token], timeoutSeconds: 180 }, (r) =>
      svc.panel(r, token.value()),
    ),
    customerWhatsApp: onCall({ region, cors: true }, svc.customer),
    waProfileCreated: onDocumentCreated(trigger("mlmprofiles/{id}"), (e) => svc.created(e.data)),
    waPurchaseChanged: onDocumentWritten(trigger("paymentPurchases/{id}"), (e) =>
      svc.paid(e.data.before.data(), e.data.after.data(), e.params.id),
    ),
    waJobCreated: onDocumentCreated(
      { ...trigger("_waJobs/{id}"), secrets: [token], concurrency: 5 },
      (e) => (e.data.data().due <= Date.now() ? svc.dispatch(e.params.id, token.value()) : undefined),
    ),
    waProcessDue: onSchedule(
      {
        region,
        schedule: "every 5 minutes",
        timeZone: "Asia/Kolkata",
        timeoutSeconds: 240,
        secrets: [token],
        maxInstances: 1,
      },
      () => svc.drain(token.value()),
    ),
    waWebhook: onRequest({ region, secrets: [appSecret, verification] }, async (req, res) => {
      if (req.method === "GET") {
        if (
          req.query["hub.mode"] === "subscribe" &&
          req.query["hub.verify_token"] === verification.value() &&
          typeof req.query["hub.challenge"] === "string"
        )
          return res.status(200).type("text/plain").send(req.query["hub.challenge"]);
        return res.sendStatus(403);
      }
      if (req.method !== "POST") return res.sendStatus(405);
      if (!signed(req.rawBody, req.get("x-hub-signature-256"), appSecret.value()))
        return res.sendStatus(403);
      try {
        await svc.webhook(req.body);
        return res.sendStatus(200);
      } catch {
        return res.sendStatus(503);
      }
    }),
  };
};
