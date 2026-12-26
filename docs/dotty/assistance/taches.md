# Track, minimize, and resume a task

Note the active task, its project, edition, and range. Minimizing the window lets you resume your
work while a compatible task runs. Check the result before running the same task again or changing
the same passages.

## Reference workflow in the English interface

### Start and minimize

Start a supported task such as trimming. Check the edition and selected passages. The window stays
open when processing starts. Choose **Minimize** to move it to the floating task tray. Drag the tray
by a task name to keep it clear of the timeline.

Keep the application running while you edit or open another project. Select the task name in the
tray to return to the project and reopen the task. Save the current project if prompted. The stop
button beside the task name asks you to confirm cancellation.

**Queued** means the task is waiting. **Processing** means work is in progress. **Awaiting reply**
can require you to paste an answer. **Ready for review** means you still need to check the proposed
changes.

### Change request size

Use **Settings → AI & transcription → Requests**. Adjust transcript analysis separately from
translation. Larger requests reduce round trips but can produce incomplete answers. Reduce the size
when the last passages keep going missing. Estimates change with pauses, text length and protected
passages.

### Continue after an interruption

Read **Partial results** and the activity log. Validated batches can remain applied after
cancellation or quota exhaustion. Inspect completed passages before retrying only unfinished work.
If the editor reports a changed source, reopen the task from the current revision.

Use cancel and confirm only when you want processing to stop. If a target is protected, let the job
finish or stop it before changing the same item. Minimizing a job is different from quitting the
application.

## Further reading

- [Choose between community AI, a personal key, and copy-paste](../assistance/acces-ia.md)
- [Split a translation manually, by recovery, or with AI](../traductions/decoupage.md)

**V4 references** — [TaskTray.svelte](../../../src/lib/components/modals/TaskTray.svelte),
[AiRunStatusCard.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/shared/AiRunStatusCard.svelte),
[AiBatchSettings.svelte](../../../src/lib/components/settings/AiBatchSettings.svelte).

[Manual contents](../README.md)
