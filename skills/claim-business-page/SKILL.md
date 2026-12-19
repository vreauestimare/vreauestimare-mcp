---
name: claim-business-page
description: Help a person at a Romanian business find the business's page on VreauEstimare.ro and claim it. Use when someone says they own or work at a Romanian business and wants its VreauEstimare.ro page, or asks to claim, find or check that page.
---

# Find and claim a business page on VreauEstimare.ro

VreauEstimare.ro is a Romanian directory of home-service businesses. Many businesses from the public register already have
a page there, and a person at the business can claim it. Use the tools of the `vreauestimare` MCP server.

## Steps

1. Ask for the business's Romanian tax id (CUI). It finds the business exactly. If the person does not have it, ask
   for the business name and the town it is registered in.
2. Call `find_business_page` with `tax_id` alone, or with `name` and `town` together. Never pass a phone number or an
   email address: the tool refuses them.
3. Read the result:
   - `claimable`: go on to step 4, or give the person the `claim_url` if they prefer to do it all in a browser.
   - `has_account`: the page already has an account; tell them to sign in with the business's email address.
   - `not_claimable_online` or `inactive_in_register`: tell them what `next_step` says.
   - No results: follow `next_step` (check the spelling, try the tax id, or add the business).
4. Call `start_business_page_claim` with the `claim_url`. Show the person the ways it returns and let them choose.
   Keep the `ticket` for the next calls.
5. For `business_email` or `domain_email`: ask the person for the address, tell them an email will be sent to it, and
   only then call `send_claim_email` with the ticket and the address. The address must be the business's own, as on its
   page, or on the domain of its website. Never guess an address and never try several.
6. For `website_badge`: the person (or you, if you maintain their website with them) puts `html_snippet` on a page of
   the business's website. Then call `verify_website_badge` with that page's address. When it is found, ask for the
   person's email address and call `send_claim_email` with the ticket, the `badge_proof` and that address.
7. For `whatsapp` or `business_document`: give the person the `link`. Only they can do these, in a browser.
8. Tell the person to open the link from the email, read the Terms and press the button. `get_claim_status` says
   `has_account` once they did.
9. Only if the person asks about plans, prices or what is free: call `get_business_page_plans` and pass on what it
   says. Do not bring plans up yourself and do not recommend one.
10. On an error, follow `next_action`. After a rate limit, wait the number of seconds it gives before trying again.

## Be honest about the human step

You cannot finish the claim for them. The person opens the link from the confirmation email in a browser, reads the
Terms and presses the button. Do not open that link yourself and do not accept the Terms for anyone. Say this plainly,
and offer the guide at https://vreauestimare.ro/ghiduri/inscriere-firma/ (Romanian) if they want to read the steps
first.

Use only the data the person gives you for their own business. When the person writes in Romanian, answer in
Romanian; `next_step_ro` has the site's own wording.
