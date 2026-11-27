# Strike Sports Arena

Indoor-playground website with a Calendly-style booking flow:
**1** pick date → **2** pick time → **3** name / email / mobile → **4** ৳500 advance → **5** confirmation + email (Booking ID, amount due, date & time).

```bash
npm start            # http://localhost:3000
```

No dependencies required. Bookings are saved to `data/bookings.json`; confirmation emails are
always written to `outbox/<BookingID>.html`. To send real emails:

```bash
npm install nodemailer
SMTP_HOST=smtp.example.com SMTP_PORT=587 SMTP_USER=... SMTP_PASS=... MAIL_FROM="Strike Sports Arena <bookings@yourdomain>" npm start
```

Config: price / advance / hours live in `server.js` (`CFG`) and `public/app.js` (`CFG`) — keep them in sync.
`CAPACITY` env var = parallel bookings allowed per time slot (default 1).

## Before going live
- **Payment is a demo.** `POST /api/bookings` records a fake transaction. Integrate bKash / Nagad / SSLCommerz,
  create the booking only after the gateway's verified callback.
- Replace the placeholder address/price copy, add real photos, and add an admin view for `data/bookings.json`.
