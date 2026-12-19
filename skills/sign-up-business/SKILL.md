---
name: sign-up-business
description: Help a person at a Romanian business that has no page on VreauEstimare.ro yet sign it up. Use when someone says they own or work at a Romanian business, wants it listed on VreauEstimare.ro, and the business has no page yet, or when a search finds no page for its tax id.
---

# Sign up a business on VreauEstimare.ro

VreauEstimare.ro is a Romanian directory of home-service businesses. A business that is active in the public register
but has no page there can be signed up. Use the tools of the `vreauestimare` MCP server. A business that already has a
page is not signed up a second time: claim its page with the `claim-business-page` skill instead.

## Steps

1. Ask for the business's Romanian tax id (CUI). Sign-up needs it: without a tax id, a person at the business signs up
   in a browser at https://cont.vreauestimare.ro/inscriere.
2. Optional but useful: call `find_business_page` with `tax_id` alone. If the business already has a page, use the
   claim path and stop here.
3. Call `start_business_signup` with the tax id. It returns the business's official name and town from the public
   register and a `ticket` (valid 24 hours). Keep the ticket for the next calls. Show the person the official name and
   ask if it is their business.
4. Call `list_signup_options` for the town and field-of-activity slugs, and read `fields` for what to collect.
5. Ask the person for each detail. Never invent or guess a phone number, an address or an email address, and do not
   fill a field from the register unless the person says it is right. Ask for the email address of the person at the
   business: the confirmation link goes there and nowhere else.
6. Call `check_business_signup` with the ticket, the details and the person's email address (the site checks the
   address too only when it is part of the call). If `valid` is false, ask the person for the right value of each field
   in `field_errors` (`message_ro` is the site's own wording, in Romanian; `email` can be one of the fields) and check
   again.
7. When the check passes, show the person the details and the email address, say that an email with a confirmation link
   will be sent to that address, and ask for their go-ahead. Only after a clear yes, call `send_signup_email` with the
   same ticket, details and email address. Never call it twice to see what happens.
8. Give the person `sent_to` (the masked address) and `link_valid_for`, and keep `status_ticket`. Tell them to open
   the link from the email in a browser, read and accept the Terms, pass the anti-robot check and press the button.
9. `get_signup_status` with the `status_ticket` says where it stands: `waiting_for_confirmation`,
   `waiting_for_approval`, `approved` or `not_approved`.
10. Only if the person asks about plans, prices or what is free: call `get_business_page_plans` and pass on what it
    says. Do not bring plans up yourself and do not recommend one.
11. On an error, follow `next_action`. After a rate limit, wait the number of seconds it gives before trying again. If
    the answer of `send_signup_email` is `send_unconfirmed`, ask the person to look for the email in Inbox and Spam
    before sending again.

## Be honest about the human step

You cannot finish the sign-up for them. The person opens the link from the confirmation email in a browser, reads and
accepts the Terms, passes the anti-robot check and presses the button. Do not open that link yourself, do not accept
the Terms for anyone and do not try to pass the check. Say this plainly, and offer the guide at
https://vreauestimare.ro/ghiduri/inscriere-firma/ (Romanian) if they want to read the steps first.

Use only the data the person gives you for their own business. When the person writes in Romanian, answer in
Romanian; `next_step_ro` has the site's own wording.
