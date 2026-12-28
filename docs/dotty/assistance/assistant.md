# Use the assistant in the editor

Specify the target and the scope of the help you want, for example, improving the readability of the
only translation while preserving the Arabic. Review the scope and compare the preview with the
original before confirming. Remove private information from screenshots.

## Reference workflow in the English interface

### Ask a focused question

From Home, ask how to start a video. Inside a project, name the target and the result you want. Try
“Make the English translation easier to read without changing the Arabic.” Describe which clips or
tracks to leave alone.

Read the notice before **Accept and continue**. Use **Attach an image** for a visual reference. The
limit shown is four PNG, JPEG, or WebP files under 5 MB each. Remove private details from
screenshots first.

### Inspect a proposal

For a small first change, ask for a soft shadow on the Arabic. Choose **Preview result** when
offered and check another verse. Use **Hide preview** to compare with the current design. Check
which layers the proposal changes, then choose **Apply** to commit the edit or **Decline** to
dismiss it.

Dotty can propose supported changes to styles, overlays, cuts, transitions, and export settings.
Check the target when mapping a preset to several translations. If you have edited the project since
the suggestion, ask for a new proposal. A locked or missing target cannot be changed.

### Find a guide or play a tutorial

Ask how to carry out the task. For a matching public guide, use **Documentation** beside the answer.
A matching episode appears below it. Use the player controls to start, pause or expand it. If the
video cannot load, open the article. The handbook can have several episodes for one page. For
example, manual trimming and AI trimming use different videos. Pick the one matching the method.

[Public guide and tutorial catalogue](../../../src/lib/services/ai/guides.ts).

### Inspect large changes

For a project-wide question, specify the edition or scope. Dotty can inspect the complete project
and prepare bulk changes through restricted scripts. Review the affected objects and the before and
after values in the proposal, including JSON details for less common changes. Removing a translation
affects that edition across the project. Apply only after reviewing the target. Use Undo in the
project to revert the applied edit. A request to explain something needs no edit.

In a speech project, Dotty can propose edits to translated text and citations across multiple
subtitles. Review the before and after text before applying. Edits clear word links and inline
formatting on the changed portions only. Quran references and locked tracks stay protected. See
[how the editor applies a proposal](../../../src/lib/services/ai/documentEdits.ts).

### Return to a conversation

Use **Expand** for a longer answer and **Restore** to return to the dock. **History** includes
conversations from Home and other projects. Check the project name and any context warning. Choose
**New conversation** to start with a clean context. **Stop** interrupts an active reply.

> In Community AI chat, Quran Caption and OpenAI receive recent messages, attachments, and open
> project context. This can include unsaved text and local paths. Administrators can read messages
> and replies. The notice says chat is retained until an administrator deletes it. Usage and
> moderation records are kept per installation.

## Learn more

- [Choose between Community AI, a personal key, and copy-paste](../assistance/acces-ia.md)
- [Choose the target, typography, position, and contrast](../style/texte.md)

**V4 reference** — [Assistant.svelte](../../../src/lib/components/ai/Assistant.svelte).

[Manual contents](../README.md)
