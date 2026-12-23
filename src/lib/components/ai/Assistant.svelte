<script lang="ts">
	import { tick } from 'svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import CollapsedPanel from '$lib/components/projectEditor/CollapsedPanel.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import Divider from '$lib/components/projectEditor/ResizableDivider.svelte';
	import AiWaiting from './AiWaiting.svelte';
	import { community, consentKey, type CommunityProgress } from '$lib/services/ai/community';
	import { assistantDock } from './assistantDock.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { encodeProject } from '$lib/editor/session/projectFile';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { destinations } from './destinations';
	import { prepare, targets, validateReply, type Reply } from '$lib/services/ai/assistant';
	import { coverImage, presetCoverTimes } from '$lib/services/styles/presetScene';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { isAndroid } from '$lib/platform/capabilities';

	let { open = $bindable(false) }: { open: boolean } = $props();
	$effect(() => {
		if (open) consent = !!localStorage.getItem(consentKey);
	});
	const copy = $derived($LL.editor.manualAi);
	const project = $derived(globalState.currentProject);
	const scope = $derived(project ? project.kind + '-' + project.detail.id : 'home');
	const mobile = $derived(display.compact);
	const dock = assistantDock(() => open);
	type Entry = {
		id: string;
		question: string;
		images?: string[];
		reply: Reply;
		state?: 'available' | 'applied' | 'declined' | 'expired';
	};
	type Thread = {
		id: string;
		scope: string;
		draft: string;
		messages: Entry[];
		scroll?: number;
		error?: string;
		busy?: number;
		pendingQuestion?: string;
		activity?: CommunityProgress;
		images: string[];
	};
	const storage = 'qc.community.chats.1';
	/** @returns {Thread[]} Restaure les fils sans réactiver les commandes d'une autre session. */
	function restore(): Thread[] {
		try {
			return JSON.parse(localStorage.getItem(storage) ?? '[]').map((t: Thread) => ({
				...t,
				images: [],
				messages: t.messages.map((m) => ({
					...m,
					state: m.state === 'available' ? 'expired' : m.state
				}))
			}));
		} catch {
			return [];
		}
	}
	let threads = $state<Thread[]>(restore());
	let selected = $state('');
	let history = $state(false);
	let consent = $state(!!localStorage.getItem(consentKey));
	const list = $derived(threads.filter((t) => t.scope === scope));
	const current = $derived(list.find((t) => t.id === selected) ?? list[0]);
	const running = new Map<string, AbortController>();
	const checks = new Map<string, () => boolean>();
	$effect(() => {
		const owner = project;
		return () => {
			if (!owner) return;
			for (const t of threads)
				for (const m of t.messages) if (checks.delete(m.id)) m.state = 'expired';
		};
	});
	let scroll = $state<HTMLDivElement>();
	let field = $state<HTMLTextAreaElement>();
	let files = $state<HTMLInputElement>();
	let tip = $state('');
	let preview = $state<{ id: string; url: string }>();
	let loading = $state('');
	const examples = $derived(
		project
			? [project.kind === 'speech' ? copy.askSpeech() : copy.askProject(), copy.askStyle()]
			: [copy.askHome(), copy.askSpeech()]
	);
	/** @returns {void} Démarre un fil lié au contexte visible. */
	function create() {
		selected = crypto.randomUUID();
		threads.unshift({ id: selected, scope, draft: '', messages: [], images: [] });
		history = false;
	}
	$effect(() => {
		if (open && !current) create();
	});
	$effect(() => {
		const data = threads.map(({ id, scope, draft, messages, scroll }) => ({
			id,
			scope,
			draft,
			// Les images restent en mémoire uniquement pendant la session.
			messages: messages.map(({ images: _, ...message }) => message),
			scroll
		}));
		try {
			localStorage.setItem(storage, JSON.stringify(data));
		} catch {
			tip = copy.invalid();
		}
	});
	$effect(() => {
		const id = current?.id;
		if (!open || !id || history) return;
		const node = scroll;
		if (node)
			void tick().then(() => {
				node.scrollTop = current?.scroll ?? node.scrollHeight;
				if (!mobile) field?.focus({ preventScroll: true });
			});
		return () => {
			if (node) {
				const t = threads.find((t) => t.id === id);
				if (t) t.scroll = node.scrollTop;
			}
		};
	});
	$effect(() => {
		const url = preview?.url;
		return () => {
			if (url) URL.revokeObjectURL(url);
		};
	});
	/** @returns {void} Masque le panneau sans interrompre la réponse. */
	function close() {
		open = false;
		history = false;
		preview = undefined;
		tip = '';
	}
	/** @param {Thread} thread Fil à retirer. @returns {void} */
	function remove(thread: Thread) {
		running.get(thread.id)?.abort();
		for (const m of thread.messages) checks.delete(m.id);
		threads = threads.filter((t) => t !== thread);
	}
	/** @param {FileList|null} input Sélection explicite. @returns {Promise<void>} Lecture locale des seules images jointes. */
	async function attach(input: FileList | null) {
		const thread = current;
		if (!input || !thread || thread.busy) return;
		thread.error = '';
		for (const file of Array.from(input)) {
			if (
				!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
				file.size > 5000000 ||
				thread.images.length >= 4
			) {
				thread.error = copy.imageError();
				return;
			}
			try {
				const reader = new FileReader();
				const url = await new Promise<string>((resolve, reject) => {
					reader.onload = () => resolve(String(reader.result));
					reader.onerror = reject;
					reader.readAsDataURL(file);
				});
				if (thread.images.length < 4 && !thread.busy) thread.images.push(url);
			} catch {
				thread.error = copy.imageError();
			}
		}
	}
	/** @param {string} [message] Instruction directe ou texte saisi. @returns {Promise<void>} Exécute la demande dans son fil d'origine. */
	async function send(message?: string) {
		const t = current;
		const question = (message ?? t?.draft)?.trim();
		if (!t || !question || t.busy || !consent) return;
		const owner = project;
		const check = owner ? projectTask(owner) : () => false;
		const revision = owner ? getProjectSession(owner).history.revision : 0;
		const controller = new AbortController();
		const id = crypto.randomUUID();
		running.set(t.id, controller);
		const draft = t.draft;
		t.pendingQuestion = question;
		if (!message) t.draft = '';
		t.busy = Date.now();
		void tick().then(() => {
			if (scroll && current === t) scroll.scrollTop = scroll.scrollHeight;
		});
		t.error = '';
		tip = '';
		try {
			const snapshot = owner ? encodeProject(owner) : undefined;
			const routes = Array.from(destinations(owner).keys());
			const editor = owner?.projectEditorState;
			const context = {
				execute: !!message,
				language: $locale,
				platform: isAndroid ? 'android' : 'desktop',
				version: globalState.settings?.appVersion,
				build: import.meta.env.MODE,
				commit: import.meta.env.VITE_QC_COMMIT,
				layout: mobile ? 'sheet' : dock.full ? 'fullscreen' : dock.shared ? 'shared' : 'expanded',
				page: globalState.currentPage,
				tab: editor?.currentTab,
				section: editor?.stylesEditor.currentPanel,
				selection: editor?.stylesEditor.selectedSubtitles.map((c) => c.id),
				cursor: editor?.timeline.cursorPosition,
				locks: owner?.content.videoStyle.styles
					.filter((s) => layerFlags(owner.content, s.target).locked)
					.map((s) => s.target),
				history: t.messages
					.slice(-6)
					.map((m) => ({ question: m.question, answer: m.reply.message, state: m.state }))
			};
			const reply = (await community(
				{
					task: 'chat',
					id,
					thread: t.id,
					message: question,
					revision,
					context,
					project: snapshot,
					images: t.images.map((img) => img.split(',')[1]),
					routes,
					targets: owner ? targets(owner) : []
				},
				controller.signal,
				(progress) => {
					const follow =
						scroll && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 100;
					t.activity = progress;
					if (follow)
						void tick().then(() => {
							if (scroll && current === t) scroll.scrollTop = scroll.scrollHeight;
						});
				}
			)) as Reply;
			validateReply(reply, snapshot);
			delete reply.candidate;
			let state: Entry['state'];
			if (reply.proposal) {
				state = 'expired';
				if (owner && check() && owner === project) {
					prepare(owner, reply.proposal);
					checks.set(id, check);
					state = 'available';
				}
			}
			const follow =
				t === current &&
				(!scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 100);
			t.pendingQuestion = undefined;
			t.messages.push({ id, question, images: t.images, reply, state });
			t.images = [];
			await tick();
			if (follow && scroll && current === t) scroll.scrollTop = scroll.scrollHeight;
		} catch (error) {
			if (!message) t.draft = draft;
			if (!controller.signal.aborted)
				t.error =
					error instanceof Error &&
					[
						copy.expired(),
						copy.invalid(),
						copy.network(),
						copy.unavailable(),
						copy.access(),
						copy.quota()
					].some((label) => label === error.message)
						? error.message
						: copy.invalid();
		} finally {
			running.delete(t.id);
			t.pendingQuestion = undefined;
			t.busy = undefined;
			t.activity = undefined;
		}
	}
	/** @param {string} target Identifiant validé localement. @returns {Promise<void>} Navigation sans mutation. */
	async function navigate(target: string) {
		const go = destinations(project).get(target);
		if (!go) {
			tip = copy.expired();
			return;
		}
		const modal = target.startsWith('tool:') || target.startsWith('translate:');
		if (mobile || modal) close();
		await tick();
		go();
		if (!mobile && !modal) {
			dock.full = false;
			if (target.startsWith('style:')) await dock.reveal();
		}
	}
	/** @param {Entry} entry Proposition du message. @param {'compare'|'apply'} action Intention explicite.
	 * @returns {Promise<void>} Validation à chaque clic, aperçu sur copie isolée. */
	async function act(entry: Entry, action: 'compare' | 'apply') {
		const owner = project;
		const proposal = entry.reply.proposal;
		const valid = checks.get(entry.id);
		if (!owner || !proposal || entry.state !== 'available' || !valid?.()) {
			entry.state = 'expired';
			return;
		}
		if (loading) return;
		loading = entry.id;
		tip = '';
		try {
			const plan = prepare(owner, proposal);
			if (action === 'apply') {
				plan.apply();
				entry.state = 'applied';
				checks.delete(entry.id);
				preview = undefined;
			} else {
				if (preview?.id === entry.id) {
					preview = undefined;
					return;
				}
				const scene = owner.clone();
				prepare(scene, proposal).apply();
				const image = await coverImage(
					scene,
					presetCoverTimes(scene)[0] ?? owner.projectEditorState.timeline.cursorPosition,
					AbortSignal.timeout(20000)
				);
				if (valid() && project === owner && open)
					preview = { id: entry.id, url: URL.createObjectURL(image) };
			}
		} catch {
			tip = copy.invalid();
		} finally {
			loading = '';
		}
	}
</script>

{#snippet bubble(question: string, images?: string[])}
	<div class="mine" dir="auto">
		{#each images ?? [] as src}
			<img {src} alt="" />
		{/each}
		{question}
	</div>
{/snippet}

{#if open && current}
	<div class:modal-wrapper={mobile} class:ai-dock={!mobile} style={dock.style}>
		{#if !mobile && !dock.full && dock.tools && !dock.shared && !dock.beside}
			<CollapsedPanel
				right
				icon="tune"
				label={$touchTimeline.inspector()}
				onclick={() => dock.openInspector()}
			/>
		{/if}
		<section
			style:height={dock.chatHeight}
			use:modalSheet={close}
			class="chat ph-no-capture bg-secondary text-primary"
			class:modal-surface={mobile}
			class:mobile
			class:beside={dock.beside}
			class:standalone={!project && !mobile && !dock.full}
			aria-label={copy.community()}
		>
			{#if !mobile && !dock.full && dock.shared && !dock.folded}
				<Divider
					orientation="horizontal"
					reverse
					unit="percent"
					referenceSize={dock.height}
					min={30}
					max={65}
					persist={false}
					bind:value={() => dock.ratio, (v) => (dock.ratio = v)}
				/>
			{/if}
			<div class="head">
				<strong>{copy.community()}</strong>
				{#if dock.tools && !mobile && !dock.full}<button
						aria-label={copy.tools()}
						title={copy.tools()}
						onclick={() => dock.toggle()}
						><span aria-hidden="true" class="material-icons"
							>{dock.shared ? 'vertical_align_top' : 'horizontal_split'}</span
						></button
					>{/if}
				<button
					aria-label={copy.history()}
					aria-pressed={history}
					onclick={() => (history = !history)}><span class="material-icons">history</span></button
				>
				<button aria-label={copy.newChat()} onclick={create}
					><span class="material-icons">add</span></button
				>
				{#if !mobile}<button
						aria-label={dock.full ? copy.restore() : copy.expand()}
						onclick={() => (dock.full = !dock.full)}
						><span class="material-icons">{dock.full ? 'close_fullscreen' : 'open_in_full'}</span
						></button
					>{/if}
				<button aria-label={$LL.common.close()} onclick={close}
					><span class="material-icons">close</span></button
				>
			</div>
			{#if !mobile && dock.folded && !dock.full}{:else if history}
				<div class="feed">
					{#each list as t (t.id)}
						<div class="flex items-center gap-2">
							<button
								class="grow truncate text-start"
								onclick={() => {
									selected = t.id;
									history = false;
								}}>{t.messages[0]?.question || t.draft || copy.newChat()}</button
							><button aria-label={copy.remove()} onclick={() => remove(t)}
								><span class="material-icons">delete_outline</span></button
							>
						</div>
					{:else}<p>{copy.empty()}</p>{/each}
				</div>
			{:else}
				<div class="feed" bind:this={scroll} aria-live="polite">
					{#if !current.messages.length && !current.busy}
						<div class="welcome">
							<span class="material-icons-outlined text-accent">forum</span>
							<h2>{copy.community()}</h2>
							{#each examples as example (example)}<button
									class="suggest"
									onclick={() => {
										current.draft = example;
										field?.focus();
									}}>{example}</button
								>{/each}
						</div>
					{/if}
					{#each current.messages as entry (entry.id)}
						{@const reply = entry.reply}
						{@render bubble(entry.question, entry.images)}
						<p dir="auto">
							{#each reply.message.split('**') as part, i (i)}{#if i % 2}<b>{part}</b
									>{:else}{part}{/if}{/each}
						</p>
						{#each reply.links.filter((link) => link.target !== 'help') as link, i (i)}<button
								class="link"
								onclick={() => navigate(link.target)}>{link.label} ↗</button
							>{/each}
						{#if reply.proposal}
							<div class="proposal">
								<p>{reply.proposal.summary}</p>
								{#each reply.proposal.changes as c (c.key)}
									<div class="change">
										<bdi
											>{c.target === 'project'
												? project?.detail.name
												: c.target === 'arabic'
													? project?.kind === 'speech'
														? $LL.editor.normalText()
														: $LL.editor.arabic()
													: (project?.content.projectTranslation.addedTranslationEditions.find(
															(e) => e.name === c.target
														)?.author ?? c.target)}</bdi
										>&ensp;{c.key === 'fade'
											? getStyleName('animation', $LL)
											: c.key === 'name'
												? ''
												: getStyleName(c.key, $LL)} →
										<bdi
											>{typeof c.value === 'boolean' ? (c.value ? '✓' : '✕') : String(c.value)}</bdi
										>
									</div>
								{/each}
								{#if preview?.id === entry.id}<img
										class="w-full rounded-lg"
										src={preview.url}
										alt={copy.compare()}
									/>{/if}
								{#if entry.state === 'available'}
									<div class="actions">
										<button
											class="btn-accent"
											disabled={!!loading}
											onclick={() => act(entry, 'apply')}
										>
											<span class="material-icons" aria-hidden="true">check</span
											>{copy.apply()}</button
										>
										<button
											class="btn"
											disabled={!!loading}
											onclick={() => {
												entry.state = 'declined';
												checks.delete(entry.id);
												preview = undefined;
											}}
											><span class="material-icons" aria-hidden="true">close</span
											>{copy.decline()}</button
										>
										{#if reply.proposal.changes[0].target !== 'project'}
											<button
												class="preview"
												disabled={!!loading}
												aria-expanded={preview?.id === entry.id}
												onclick={() => act(entry, 'compare')}
											>
												<span class="material-icons" aria-hidden="true"
													>{preview?.id === entry.id ? 'visibility_off' : 'visibility'}</span
												>
												{loading === entry.id
													? copy.reading()
													: preview?.id === entry.id
														? copy.hidePreview()
														: copy.compare()}
											</button>
										{/if}
									</div>
								{:else if entry.state === 'expired'}<p>{copy.expired()}</p>
									<button class="link" onclick={() => send(entry.question)}
										>{copy.recompute()}</button
									>
								{:else}<span class="material-icons"
										>{entry.state === 'applied' ? 'task_alt' : 'block'}</span
									>{/if}
							</div>
						{/if}
					{/each}
					{#if current.pendingQuestion}
						{@render bubble(current.pendingQuestion, current.images)}
					{/if}
					{#if current.busy}
						<AiWaiting startedAt={current.busy} activity={current.activity} />
					{/if}
					{#if current.error || tip}<p role="alert" class="text-red-400">
							{current.error || tip}
						</p>{/if}
					{#if !consent}<div class="notice">
							<p>{copy.privacy()}</p>
							<button
								class="btn-accent"
								onclick={() => {
									localStorage.setItem(consentKey, '1');
									consent = true;
								}}>{copy.accept()}</button
							><button class="btn" onclick={close}>{$LL.common.cancel()}</button>
						</div>{/if}
				</div>
				<form
					onsubmit={(e) => {
						e.preventDefault();
						void send();
					}}
					ondragover={(e) => e.preventDefault()}
					ondrop={(e) => {
						e.preventDefault();
						void attach(e.dataTransfer?.files ?? null);
					}}
				>
					<div class="context" title={copy.privacy()}>
						{project ? copy.context() + ' — ' + project.detail.name : copy.noProject()}
					</div>
					{#each current.busy ? [] : current.images as src, i (i)}<button
							class="thumb"
							type="button"
							aria-label={copy.remove()}
							onclick={() => current.images.splice(i, 1)}><img {src} alt="" />×</button
						>{/each}
					<div class="compose">
						<input
							hidden
							type="file"
							accept="image/png,image/jpeg,image/webp"
							multiple
							bind:this={files}
							onchange={() => {
								if (files) {
									void attach(files.files);
									files.value = '';
								}
							}}
						/>
						<button
							type="button"
							aria-label={copy.attach()}
							disabled={!!current.busy}
							onclick={() => files?.click()}
							><span class="material-icons">add_photo_alternate</span></button
						>
						<textarea
							dir="auto"
							rows="1"
							bind:this={field}
							bind:value={current.draft}
							readonly={!!current.busy}
							placeholder={copy.promptHint()}
							aria-label={copy.promptHint()}
							onpaste={(e) => {
								if (e.clipboardData?.files.length) {
									e.preventDefault();
									void attach(e.clipboardData.files);
								}
							}}
							onkeydown={(e) => {
								e.stopPropagation();
								if (e.key === 'Escape') close();
								if (e.key === 'Enter' && !e.shiftKey && !mobile && !e.isComposing) {
									e.preventDefault();
									void send();
								}
							}}
						></textarea>
						{#if current.busy}<button
								type="button"
								aria-label={copy.stop()}
								onclick={() => running.get(current.id)?.abort()}
								><span class="material-icons">stop_circle</span></button
							>
						{:else}<button
								type="submit"
								class="btn-accent"
								aria-label={copy.send()}
								disabled={!consent || !current.draft.trim()}
								><span class="material-icons">arrow_upward</span></button
							>{/if}
					</div>
				</form>
			{/if}
		</section>
	</div>
{/if}

<style>
	@media (min-width: 1000px) {
		:global(body:has(.chat.standalone) [data-display] > main) {
			margin-inline-end: 410px;
		}
		:global(body:has(.chat.standalone) [data-display] > main .content > .heading) {
			flex-wrap: wrap;
		}
	}

	/* La timeline s’arrête au chat et passe sous les 32 px de l’inspecteur replié. */
	:global(.timeline-layout:has(.qc-above-timeline) :is(.panel-transport, .timeline-bottom)) {
		grid-column-end: r-start;
	}
	:global(
		.timeline-layout:has(.qc-above-timeline.qc-covered) :is(.panel-transport, .timeline-bottom)
	) {
		justify-self: start;
		width: calc(100% + 32px);
	}
	:global(.qc-docked) {
		padding-bottom: var(--chat-height) !important;
		box-sizing: border-box;
	}
	:global(.qc-covered) {
		visibility: hidden !important;
	}
	.ai-dock {
		position: fixed;
		z-index: 45;
		display: flex;
	}
	.ai-dock .chat {
		flex: 1;
		min-width: 0;
	}
	.chat {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		font-size: 14px;
		container-type: inline-size;
	}
	.chat.beside,
	.chat.standalone,
	:global(.ai-dock .rail + .chat) {
		border-inline-start: 1px solid var(--border-color);
	}
	.chat.mobile {
		border: 1px solid var(--border-color);
		border-radius: 12px;
		box-shadow: 0 10px 28px #0002;
		position: relative;
		width: 100%;
		height: min(88dvh, var(--visible-height, 100dvh));
		max-height: var(--visible-height, 100dvh);
		padding-bottom: env(safe-area-inset-bottom);
	}
	.head,
	.compose {
		display: flex;
		align-items: center;
		gap: 3px;
	}
	.head {
		padding: 5px 8px;
		border-bottom: 1px solid var(--border-color);
		flex: none;
	}
	.head strong {
		flex: 1;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		padding-inline: 5px;
		font-size: 13px;
	}
	button {
		cursor: pointer;
		min-height: 32px;
		padding: 5px;
		border-radius: 8px;
		font-size: 13px;
	}
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	button:not(.btn-accent):hover,
	button[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.material-icons {
		font-size: 19px;
		vertical-align: middle;
	}
	.feed {
		flex: 1;
		min-height: 0;
		overflow: auto;
		overscroll-behavior: contain;
		overflow-wrap: anywhere;
		line-height: 1.55;
		padding: 12px max(12px, calc((100% - 740px) / 2));
	}
	.welcome {
		display: grid;
		gap: 8px;
		place-items: center;
		margin: 3% auto 16px;
	}
	.welcome span {
		font-size: 30px;
	}
	h2 {
		font-size: 18px;
		font-weight: 650;
		margin-bottom: 6px;
	}
	.suggest,
	.proposal,
	.notice {
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		padding: 10px 12px;
		border-radius: 12px;
	}
	.suggest {
		text-align: start;
		width: 100%;
	}
	.notice,
	.change,
	.context {
		font-size: 12px;
		color: var(--text-secondary);
	}
	p {
		white-space: pre-wrap;
		margin: 6px 0;
	}
	.mine {
		white-space: pre-wrap;
		margin: 18px 0 12px auto;
		width: fit-content;
		max-width: 92%;
		background: var(--bg-accent);
		padding: 9px 13px;
		border-radius: 15px 15px 3px 15px;
	}
	.mine img {
		display: block;
		max-width: min(100%, 260px);
		max-height: 180px;
		margin: 0 0 6px auto;
		border-radius: 8px;
	}
	.link {
		color: var(--accent-primary);
		text-decoration: underline;
		text-underline-offset: 3px;
		display: block;
	}
	.feed .btn,
	.feed .btn-accent {
		margin: 6px 4px 2px 0;
		padding: 7px 12px;
	}
	.actions {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 6px 8px;
		margin-top: 12px;
	}
	.feed .actions button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		margin: 0;
		padding: 7px 4px;
	}
	.actions .material-icons {
		font-size: 17px;
	}
	.actions .preview {
		grid-column: 1 / -1;
		color: var(--accent-primary);
	}
	form {
		padding: 4px max(8px, calc((100% - 740px) / 2)) 9px;
		flex: none;
	}
	.context {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		margin: 2px 6px 6px;
	}
	.compose {
		padding: 5px;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 14px;
	}
	.compose:focus-within {
		border-color: var(--accent-primary);
	}
	.compose textarea {
		flex: 1;
		field-sizing: content;
		min-height: 0;
		max-height: calc(5lh + 10px);
		min-width: 0;
		border: 0;
		border-radius: 0;
		outline: none;
		box-shadow: none;
		background: transparent;
		resize: none;
		font: inherit;
		padding: 5px;
		line-height: 1.35;
	}
	.thumb {
		position: relative;
	}
	.thumb img {
		height: 38px;
		display: inline;
	}
	.mobile button {
		min-height: 42px;
	}
	@container (max-width:335px) {
		.head strong {
			display: none;
		}
		.head {
			justify-content: space-between;
		}
		.welcome span,
		.welcome h2 {
			display: none;
		}
	}
</style>
