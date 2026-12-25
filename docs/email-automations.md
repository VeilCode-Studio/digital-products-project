# Email automations and shop sending addresses

Marketing email (campaigns and automations) leaves from each shop's own domain through Amazon SES. Order, sign-in
and other transactional email stays on Resend.

| Part | Where |
| --- | --- |
| Amazon SES requests | `lib/ses.ts` |
| A shop's sending address, DNS records, pausing | `lib/email-senders.ts`, `/admin/email-sender` |
| Handing over one marketing email, limits, duplicates | `lib/marketing-send.ts` |
| The welcome series | `lib/email-automations.ts`, `/admin/automations` |
| Bounces and spam reports | `lib/ses-events.ts`, `/api/webhooks/ses` |
| Sending what is due, every 5 minutes | `/api/cron/email-automations` |

## Rules the code keeps

- A shop without a verified domain sends nothing, tests included. There is no shared address to fall back on.
- The sending domain is `mail.<shop domain>`, so website and mailbox records are never touched. Records are only added.
- A catch-all record (`*.brand.com`) stops covering a name once anything exists at or below it. If only a catch-all keeps a shop online, its own website record comes first (`websiteRecords`), added automatically where we manage the DNS and shown first where the merchant does.
- `email_sends` is written before an email is handed over and is unique per person and email. An unclear answer from
  Amazon is never retried.
- `email_enrolments` keeps one row per person per automation for good, so nobody restarts a series.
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
