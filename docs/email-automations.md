# Email automations and shop sending addresses

Marketing email (campaigns and automations) leaves from each shop's own domain through Amazon SES. Order, sign-in
and other transactional email stays on Resend.

| Part | Where |
| --- | --- |
| Amazon SES requests | `lib/ses.ts` |
| A shop's sending address, DNS records, pausing | `lib/email-senders.ts`, `/admin/email-sender` |
| Handing over one marketing email, limits, duplicates | `lib/marketing-send.ts` |
| The four series: drafts, wording, limits | `lib/email-automations-shared.ts` |
| Saving, switching, sending what is due, results | `lib/email-automations.ts`, `/admin/automations` |
| A bag left at checkout: the tick box, the series or the plain reminder | `lib/bag-follow-up.ts`, `lib/bag-reminders.ts` |
| Products chosen for each person | `lib/email-picks.ts` |
| Counting clicks | `lib/email-clicks.ts`, `/api/email-click` |
| Bounces and spam reports | `lib/ses-events.ts`, `/api/webhooks/ses` |
| Sending what is due, every 5 minutes | `/api/cron/email-automations` |

## Rules the code keeps

- A shop without a verified domain sends nothing, tests included. There is no shared address to fall back on.
- The sending domain is `mail.<shop domain>`, so website and mailbox records are never touched. Records are only added.
- A catch-all record (`*.brand.com`) stops covering a name once anything exists at or below it. If only a catch-all keeps a shop online, its own website record comes first (`websiteRecords`), added automatically where we manage the DNS and shown first where the merchant does.
- `email_sends` is written before an email is handed over and is unique per person and email. An unclear answer from
  Amazon is never retried.
- `claim_marketing_email` makes the last check as it writes that row, holding the person's row: still agreed to this
  shop, series still on, and no other marketing email from the shop in 24 hours, campaigns included. An email that has
  to wait goes out once the 24 hours are up. Campaigns sent through Resend use it too.
- `email_enrolments` keeps one row per person, automation and occurrence. The occurrence is `once` for a sign-up, so
  nobody restarts the welcome series; for the others it is the checkout, the order, or the last order before a quiet
  spell.
- Stripe never tells us the email typed on an unpaid checkout, so the unfinished-checkout series can only reach people
  who gave theirs in the bag, ticked the box there and confirmed the address. `checkouts.reminder_sent_at` is claimed
  by the series or by the plain reminder, whichever has it first: nobody gets both.
- `start_email_series` starts the after-purchase and win-back series from the orders themselves, on every run of the
  job. Orders placed before the series was switched on never count.
- An order is credited to the last series email its buyer clicked in the 7 days before (`email_series_results`).
- Daily limits grow with the age of the domain: 100, 500, 2,000, then 5,000.
- A shop is paused at 5% bounces (at least 5) or 0.1% spam reports (at least 2) over 14 days. Only the platform owner
  can resume it, on Platform controls.

## Switching it on

1. In the AWS account create the configuration set `podstore-marketing`, an SNS topic for its Bounce and Complaint
   events, and an HTTPS subscription from that topic to `https://<production host>/api/webhooks/ses`. The app confirms
   the subscription itself, so deploy with `SES_EVENTS_TOPIC_ARN` set before subscribing.
2. Create an IAM user limited to: `ses:GetAccount`, `ses:CreateEmailIdentity`, `ses:GetEmailIdentity`,
   `ses:DeleteEmailIdentity`, `ses:PutEmailIdentityMailFromAttributes`, `ses:CreateTenant`,
   `ses:CreateTenantResourceAssociation`, `ses:SendEmail`.
3. Set `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY` and `SES_EVENTS_TOPIC_ARN` in Vercel.
4. Ask Amazon for production access. Until it is granted production stays in the "waiting" state: shops can set up their
   domain and write emails, and campaigns keep going out through Resend. Outside production, sending works as soon as
   the settings exist, but only to `EMAIL_ALLOWLIST`.
