# Choosing between community AI, a personal key, and copy and paste

Choose the task first. For text tools that offer all three modes, compare the setup and the data
sent. Audio segmentation and transcription have their own options. Never paste a key into a
conversation or screenshot.

## Reference workflow in the English interface

### Community AI

Open a supported text task and choose **Community AI**. Read the data notice and check the selected
range. A task sends its selected batches. Chat uses broader project context. Review sensitive
material before continuing.

The administrator sets the model and reasoning effort separately for each community tool. **Trim
with AI** defaults to GPT-6.1 Terra with medium effort. Older versions that only accept Luna keep
using it. These settings do not affect a personal API key or copy and paste.

Choose **Accept and continue** after reviewing the notice. In **Remaining**, check today’s and this
week’s allowances and the **Resets** time. The app can show allowances for the current tool, chat,
or the shared service. If capacity is busy, retry later. If an update is required, install the
offered version before retrying.

### Waiting, retries and limits

You can ask Dotty a question while a batch is running. When the batch occupies your usual slots, the
app can send one additional chat request. The server may still queue it if the service is full, the
extra slot is disabled, or your individual quota requires sequential processing. QC reports whether
its checks accepted a reply so the service can track corrections without sending the reply again. A
missing token count does not discard a valid answer. If you have an individual token limit, QC
allows up to three unmetered calls per quota period. They appear as a separate call limit and reset
with your daily or weekly token allowance. The measured token total excludes those calls.

When the service is busy, **In queue** shows your current position in the chat, tool or batch. The
number can change as interactive requests and older jobs gain priority. Processing starts
automatically. Cancelling a queued request stops it before it uses a model call. Temporary
congestion or rate limiting can trigger an automatic retry. Avoid repeatedly sending the same
request while it waits. A 429 can indicate a concurrent request or a temporary service limit. Read
the reason and any reset time displayed before assuming your personal allowance is exhausted. Check
completed batches before starting again. A service interruption does not disable a personal API key
or manual copy and paste on tools that offer them.

[Community request handling](../../../src/lib/services/ai/community.ts).

### Configure a personal key

In **Settings → AI & transcription → Text**, choose a provider. The app includes OpenAI, Gemini,
Meta, OpenRouter, Groq and DeepSeek options. Quick presets populate the endpoint and model. Enter
your own matching API key and check that your account supports the selected model.

Use the recommended automatic reasoning setting first. Higher effort can cost more and take longer.
Available choices depend on the endpoint and model. Test a single short passage with **Personal
key** before requesting a series. Check your provider’s billing and retention settings.

> Treat settings files as private. Desktop text API keys can be stored in plain text. Never include
> a key in a preset, public issue, or screenshot.

### Copy and paste

In a tool with **Copy and paste**, choose **Prepare prompts**, then **Copy prompt**. Read the prompt
and send it in a new conversation in your chosen AI chat. Paste the entire reply back in Quran
Caption and choose **Check reply and continue**. Repeat for each prompt and review the results
before applying them.

If a reply fails validation, use **Copy retry prompt** in a new conversation and replace that reply.
Previously checked replies are kept for the session. If the project has changed, prepare fresh
prompts from the updated text.

### What leaves the device?

Local recitation alignment processes audio on the device. Cloud alignment uploads an audible mix to
QUD via Hugging Face. Automatic speech transcription sends the chosen audio to the configured
transcription provider. Personal text tasks send their prepared material to the configured text
endpoint.

Community splits are a separate matching service. They share the edition, verse text, and Arabic
boundaries. Turn off **Use community splits** to opt out when adding an edition. A local edit does
not require opening Dotty or submitting a text task.

## Further reading

- [Estimate requests, check a reply, and resume a task](../assistance/requetes.md)
- [Track, reduce, and resume processing](../assistance/taches.md)
- [Segment automatically locally or in the cloud](../coran/segmentation.md)
- [Transcribe, edit, and time a spoken recording](../discours/transcrire.md)

**V4 references** — [AiAccessTabs.svelte](../../../src/lib/components/ai/AiAccessTabs.svelte),
[ManualAiWorkflow.svelte](../../../src/lib/components/ai/ManualAiWorkflow.svelte),
[AiKeySettings.svelte](../../../src/lib/components/settings/AiKeySettings.svelte).

[Manual contents](../README.md)
