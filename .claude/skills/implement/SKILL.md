---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
---
Active tickets - 
!`bd ready --json`

You can use subagents to work on the tickets. 
Spawn multiple subagents in parallel if tickets are independent of each other.
Mark the ticket in progress once you start working on it. (using bd)

Once done, do basic code review to review the work and implement any changes if required.

Keep working until there are no more tickets to work on in the backlog.

Mark the ticket as completed once its work is completed and reviewed.
`bd update`

Do not git commit or push any code to the repository. The code will be committed and pushed manually once all the work is completed.