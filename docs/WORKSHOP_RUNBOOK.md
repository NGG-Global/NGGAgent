# Workshop runbook

Last updated: 2026-11-28, Phase 9.

How to plan, run and close a workshop in NGG Simulation Studio, and what to do when something goes wrong. For facilitators (organisation administrators and creators). The figures behind the advice are in CAPACITY_PLANNING.md.

Workshop Mode needs migration 10 in the shared Supabase project (MANUAL_ACTIONS.md, A13) and live AI. In demo mode the Workshops page shows labelled sample data only.

## 1. Before the workshop (a day or more ahead)

1. **Publish the simulation version** the workshop will use (editor, Publish). A workshop always uses one fixed published version; publishing a new version later does not change it.
2. **Create the workshop** (Workshops, New workshop) and fill in:
   - **Expected participants** and **most participants in conversation at once.** With today's configuration, keep the second at **8 or fewer** (the database limit; CAPACITY_PLANNING.md, section 3). Others wait in the waiting room and enter in order of arrival.
   - **Expected conversation length** and **most participant messages**, at most the version's own limit.
   - **Admission policy.** Prefer **gradual** (for example 4 a minute) when everyone will start together: it spreads the opening peak. **Manual** lets you admit people yourself. **Open** fills every free place at once.
   - **Feedback timing.** Prefer **after most conversations end**: feedback runs when a quarter of the places or fewer are still talking, so live conversations never wait for it. **Started by the facilitator** gives you full control. **Immediately** suits small groups only.
   - **Entry opens and closes.** After the closing time no one new enters; conversations already running may finish.
   - **Request budget.** Use the button "From the estimate"; it covers every conversation message, every feedback and the expected retries.
3. **Read the capacity estimate** beside the form. It separates configured, observed, measured and estimated figures. If it says "exceeds capacity", read the binding limit and the warnings and change the plan (fewer at once, a smaller group, another day) rather than hoping it works. The estimate is conservative but not a guarantee.
4. **Check the AI providers page** (administrators): all providers healthy, the kill switch off, today's remaining requests.
5. **Create the participant link** on the workshop's dashboard and copy it at once: it is shown only once. Share it only with the workshop's participants. Creating a new link revokes the old one. Optionally add an access code (shown once with the link; show it in the room rather than sending it with the link) or require sign-in (members of the organisation only; participants without an account cannot enter).

## 2. Opening the workshop

1. Open the dashboard (Workshops, the workshop's name) and select **Open the workshop**. Participants who arrived early were already waiting with their place kept; they enter in order of arrival.
2. Tell participants that if all places are taken they will see their place in the queue and the conversation will open by itself. They should keep the page open; after a lost connection they can return to the same link on the same device and keep their place.

## 3. During the workshop: reading the dashboard

The dashboard refreshes every 10 seconds while it is open.

| Area              | What it shows                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Summary           | Waiting, in conversation, finished, feedback pending, AI requests used of the budget                                                                                                             |
| Admission         | State (open, paused, closed), free places, admissions in the last minute, policy                                                                                                                 |
| Participant link  | Link status and conversations started                                                                                                                                                            |
| Feedback          | Ready, pending and cancelled feedback; timing; processing controls                                                                                                                               |
| Request budget    | Used, reserved for conversations in progress and pending feedback, and the budget                                                                                                                |
| AI service        | **Service-wide** figures (all workshops and rehearsals): requests waiting, each model's state, median and p95 response time, failures in the last hour, remaining requests this minute and today |
| Capacity estimate | The estimate for the saved settings with today's observed use (select "Calculate estimate")                                                                                                      |

Response times of 10 seconds or more, models "waiting" or "temporarily off", and a growing queue are the signs to slow admissions down.

## 4. Controls

None of the controls shortens a conversation that is already in progress.

| Control                           | Effect                                                                                                        | When to use it                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Pause admission / resume          | No one new enters; those waiting keep their place                                                             | Response times rise, a provider fails, or you need a break         |
| Admit (manual policy)             | Lets the next N participants in the queue enter                                                               | To pace entry yourself                                             |
| Most participants at once         | Changes the limit for new admissions only                                                                     | Lower it when the service struggles; raise it when it has headroom |
| Participants per minute (gradual) | Changes the admission rate                                                                                    | Same                                                               |
| Clear the queue                   | Those waiting are told no place is available                                                                  | The workshop is full for the day                                   |
| Close entry                       | No one new enters, those waiting are told entry has closed; cannot be reopened                                | At the end of the admission window                                 |
| Pause feedback / resume           | Feedback is held back; participants see that it is paused                                                     | Live conversations need all the capacity                           |
| Release feedback to participants  | Participants with the page open get their feedback without waiting for the end                                | Most conversations are done                                        |
| Prepare pending feedback          | Prepares feedback one at a time while your page is open, at lower priority than conversations; can be stopped | Facilitator-started timing, or participants who closed the page    |
| Cancel pending feedback           | Finished conversations without feedback get none; participants are told                                       | Feedback cannot be prepared today and you will give it another way |
| Update the budget                 | Changes the request budget; it cannot go below what is used and reserved for running conversations            | The estimate was too low                                           |

## 5. Incidents

| Situation                                                       | What participants see                                       | What to do                                                                                                                                                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A provider is throttling or down                                | A waiting notice; their message is kept and sent again      | Pause admission until response times settle. The coordinator fails over to other approved models of the same privacy class and quality tier.                                                 |
| Every provider is unavailable or the daily allowance is used up | A waiting notice; never invented text                       | Pause admission and feedback. Tell the group; continue another day. Do not change keys or providers to work around a quota.                                                                  |
| The request budget is used up                                   | A waiting notice                                            | Raise the budget if the estimate and today's allowance allow it; otherwise close entry.                                                                                                      |
| Feedback says "could not be prepared"                           | That message, with "try again"                              | Wait a minute and use Prepare pending feedback with retry, or cancel the pending feedback and give feedback another way. Check the evaluation capacity decision (MANUAL_ACTIONS A12 step 6). |
| The AI service was paused by an administrator                   | A waiting notice                                            | Ask the administrator; nothing is generated while it is paused.                                                                                                                              |
| A participant lost the page or the connection                   | On return to the same link: the conversation or their place | Nothing; the session and the queue place are kept. On another device they join the end of the queue.                                                                                         |
| The link was passed on outside the group                        | -                                                           | Create a new link (revokes the old one) and share it again, with an access code if needed. Conversations in progress continue.                                                               |
| Participants see "too many attempts with a wrong code"          | Their entry is refused for up to 15 minutes                 | Twenty wrong codes locked the code for everyone. Create a new link with a new code and share both again.                                                                                     |

## 6. Controlled live pilot (needs approval)

Load tests use simulated providers (CAPACITY_PLANNING.md, section 5). The figures can only be confirmed on the live service, with the developer's explicit approval for the run and within the free quotas:

1. Fictional simulation only (decision B3). Agree the date with the administrator so no other workshop runs.
2. A workshop with 3 facilitators acting as participants, at most 3 at once, 6 messages each, feedback after the conversations. Expected use: about 18 conversation requests, 3 evaluations and their retries, well inside the daily allowances.
3. During the run, record from the dashboard: response times (p50, p95), the models used, waiting notices, and how long feedback took.
4. Afterwards, record from the Cloudflare dashboard the Worker requests, CPU time and Workers AI neurons used, and from the Supabase dashboard the database load. Add the figures as measurements in CAPACITY_PLANNING.md, section 6.
5. Increase the group size only one step at a time, and only after reviewing the previous step.

## 7. After the workshop

1. **Close entry** if it is still open.
2. Make sure pending feedback is prepared (Prepare pending feedback) or deliberately cancelled.
3. Review results in the simulation's results page; human reviews go through the review form with a reason.
4. Waiting-room tickets are deleted automatically seven days after the workshop's closing time; conversation retention follows the organisation's retention settings.
5. Note anything unexpected (waiting times, failures) for the next capacity review.
