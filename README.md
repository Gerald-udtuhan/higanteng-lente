# Higanteng Lente — Website

Photo & film studio website: portfolio, packages, booking, at bayad gamit ang GCash, Maya o bank transfer (InstaPay).
Installable bilang app ("📲 Add to Home"), English na may EN | FIL toggle.

Static site ito, kaya gumagana sa GitHub Pages. Walang server o payment gateway.

## Paano gumagana ang bayad
1. Pipili ang customer ng event, package at add-ons.
2. Sa Payment step, pipili siya ng GCash, Maya, BDO, BPI o UnionBank at makikita ang account at eksaktong halaga.
3. Magbabayad siya sa sarili niyang app, tapos ilalagay ang reference number ng transfer.
4. Ipapadala niya ang booking sa inyo sa Messenger, email o SMS (may "Copy details" din).
5. I-verify ninyo ang bayad sa app/bank ninyo, tapos kumpirmahin ang booking sa customer.

## Palitan bago gamitin
Sa `index.html`, hanapin ang `const STUDIO` at ilagay ang totoong:
- `email`, `sms` (mobile number), `messenger` (Facebook Page username)
- `accounts`: pangalan at number ng GCash, Maya at bank accounts. `qr`: path ng QR image kung meron (hal. `img/gcash-qr.png`).

Pagkatapos mag-update, palitan ang `VERSION` sa `sw.js` (hal. `hl-v5`) para lumabas ang "Update now" sa mga naka-install.

## Local preview
```
py -m http.server 3000
```
Buksan ang http://localhost:3000
