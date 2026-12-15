# procedures

One file per recurring job.

A procedure answers "how do we do this here, exactly", so the next agent does not
rediscover it or ask. It is not a tutorial and not a design doc.

What a good one contains:

- the job it covers, in one line, and who runs it
- the exact names it needs: repo, branch, workflow, artifact, file paths
- numbered steps in the order they are actually done
- a check after each step that produces something real (a green run, a test
  count, a link), so a wrong step is caught before it reaches the phone
- a "known traps" section, each with the date it was hit and what it looked like
  on the phone or in the log
- a short "do not" list for the mistakes that cost a build or lost data

To add one: create `procedures/<job>.md`, copy the shape of `sofey-build.md`, add
a line to the index below, commit on a branch and push.

| Procedure | Covers |
| --- | --- |
| [sofey-build.md](sofey-build.md) | Cutting, verifying and shipping a Sofey Android build from this repo |
