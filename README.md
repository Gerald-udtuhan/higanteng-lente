# Higanteng Lente — Website

Photo & film studio website na may portfolio, booking, at PayMongo payments.

## Local
1. Kopyahin ang `.env.example` bilang `.env` at ilagay ang PayMongo test key.
2. `node server.js` → buksan ang http://localhost:3000

## Deploy (Render)
1. Render Dashboard → **New → Blueprint** → piliin ang repo na ito.
2. Ilagay ang `PAYMONGO_SECRET_KEY` (at `PAYMONGO_WEBHOOK_SECRET` kapag may webhook na).
3. Sa PayMongo Dashboard → Developers → Webhooks: gumawa ng webhook
   - URL: `https://<your-app>.onrender.com/api/webhook`
   - Event: `checkout_session.payment.paid`
   - Kopyahin ang `whsk_...` secret sa `PAYMONGO_WEBHOOK_SECRET` sa Render.

Note: sa free plan ng Render, nabubura ang `data/bookings.json` tuwing redeploy/restart.
Ang record ng bawat bayad ay nasa PayMongo Dashboard pa rin (hanapin ang reference number `HL-...`).
