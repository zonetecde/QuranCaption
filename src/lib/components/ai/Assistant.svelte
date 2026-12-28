<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { tick } from 'svelte';
	import { on } from 'svelte/events';
	import { transitionRange } from '$lib/core/transitions';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import CollapsedPanel from '$lib/components/projectEditor/CollapsedPanel.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import MinimizeOverlay from '../projectEditor/MinimizeOverlay.svelte';
	import Divider from '$lib/components/projectEditor/ResizableDivider.svelte';
	import AiWaiting from './AiWaiting.svelte';
	import CommunityBalance from './CommunityBalance.svelte';
	import CommunityNotice from './CommunityNotice.svelte';
	import CommunityFeedback from './CommunityFeedback.svelte';
	import {
		CommunityDenied,
		community,
		consentKey,
		type CommunityProgress,
		type CommunityReceipt
	} from '$lib/services/ai/community';
	import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
	import { planFor } from './batch';
	import { recipients, collective } from '$lib/services/batch/collective.svelte';
	import { assistantDock } from './assistantDock.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { encodeProject } from '$lib/editor/session/projectFile';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { destinations, settingsMenu } from './destinations';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { guideRoutes, handbook, replyGuide } from '$lib/services/ai/guides';
	import { animationName, cameraCombinations } from '$lib/editor/styles/animations';
	import { movements, environments } from '$lib/core/cameraMotion';
	import { animationLabels } from '$lib/components/projectEditor/tabs/animations/animationLabels';
	import { animationVariantCounts } from '$lib/classes/styles/definitions/animations';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { screenKinds, type ScreenKind } from '$lib/core/screenEffects';
	import { contract } from '$lib/services/ai/aiContract';
	import {
		prepareEditor,
		translationResources,
		type prepare,
		targets,
		validateReply,
		type Reply
	} from '$lib/services/ai/assistant';
	import { coverImage, presetCoverTimes } from '$lib/services/styles/presetScene';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { getOverlayLayerOrder, layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { isAndroid } from '$lib/platform/capabilities';

	let { open = $bindable(false) }: { open: boolean } = $props();
	$effect(() => {
		if (open) consent = !!localStorage.getItem(consentKey);
	});
	const copy = $derived($LL.editor.manualAi);
	const sceneNames = $derived(
		Object.fromEntries(
			[...movements, ...environments, ...Object.keys(cameraCombinations)].map((id) => [
				id,
				$animationLabels[id as keyof typeof $animationLabels]()
			])
		)
	);
	const project = $derived(globalState.currentProject);
	const scope = $derived(project ? project.kind + '-' + project.detail.id : 'home');
	const mobile = $derived(display.compact);
	const dock = assistantDock(() => open);
	$effect(() => {
		if (open && !mobile && !dock.shared && !dock.beside)
			return on(window, 'qc-reveal-media-panel', () => void dock.reveal());
	});
	let minimized = $state(false);
	$effect(() => {
		if (open || mobile) minimized = false;
	});
	type Entry = {
		scope?: string;
		id: string;
		question: string;
		images?: string[];
		reply: Reply;
		diffs?: ReturnType<typeof prepare>['diffs'];
		appliedCount?: number;
		state?: 'available' | 'applied' | 'declined' | 'expired' | 'partial';
	};
	type Thread = {
		id: string;
		scope: string;
		projectName?: string;
		draft: string;
		messages: Entry[];
		scroll?: number;
		error?: string;
		denial?: CommunityDenied;
		busy?: number;
		pendingQuestion?: string;
		activity?: CommunityProgress;
		images: string[];
	};
	const storage = 'qc.community.chats.1';
	/** @returns {Thread[]} Restaure les propositions en attente dans leur projet d’origine. */
	function restore(): Thread[] {
		try {
			return JSON.parse(localStorage.getItem(storage) ?? '[]').map((t: Thread) => ({
				...t,
				images: [],
				messages: t.messages.map((m) => ({
					...m,
					state: m.state === 'expired' ? 'available' : m.state
				}))
			}));
		} catch {
			return [];
		}
	}
	let threads = $state<Thread[]>(restore());
	let selected = $state<{ id: string; scope: string }>();
	let history = $state(false);
	let consent = $state(!!localStorage.getItem(consentKey));
	const list = $derived(
		threads.filter((t) => t.messages.length || t.draft || t.busy || t.images.length)
	);
	const current = $derived(
		(selected?.scope === scope && threads.find((t) => t.id === selected?.id)) ||
			threads.find((t) => t.scope === scope)
	);
	/** @param {Thread} thread Fil local. @param {string} [source] Contexte du message. @returns {string} Nom actuel ou dernier nom connu du projet. */
	function origin(thread: Thread, source = thread.scope): string {
		if (source === 'home') return copy.chatHome();
		if (source === scope && project) return project.detail.name;
		const detail = globalState.userProjectsDetails.find((d) => d.kind + '-' + d.id === source);
		return detail?.name || (source === thread.scope && thread.projectName) || copy.missingProject();
	}
	const running = new Map<string, AbortController>();
	let scroll = $state<HTMLDivElement>();
	let field = $state<HTMLTextAreaElement>();
	let files = $state<HTMLInputElement>();
	let tip = $state('');
	let preview = $state<{ id: string; urls: string[] }>();
	let frame = $state(0);
	let expanded = $state('');
	let loading = $state('');
	const examples = $derived(
		project
			? [project.kind === 'speech' ? copy.askSpeech() : copy.askProject(), copy.askStyle()]
			: [copy.askHome(), copy.askSpeech()]
	);
	/** @returns {void} Démarre un fil lié au contexte visible. */
	function create() {
		selected = { id: crypto.randomUUID(), scope };
		threads.unshift({
			...selected,
			projectName: project?.detail.name,
			draft: '',
			messages: [],
			images: []
		});
		history = false;
	}
	$effect(() => {
		if (open && !current) create();
	});
	$effect(() => {
		const data = threads.map(({ id, scope, projectName, draft, messages, scroll }) => ({
			id,
			scope,
			projectName,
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
		const urls = preview?.urls;
		frame = 0;
		const timer =
			urls && urls.length > 1
				? setInterval(() => {
						frame = (frame + 1) % urls.length;
					}, 250)
				: undefined;
		return () => {
			clearInterval(timer);
			urls?.forEach((url) => URL.revokeObjectURL(url));
		};
	});
	/** @returns {void} Masque le panneau sans interrompre la réponse. */
	function close() {
		open = false;
		history = false;
		preview = undefined;
		tip = '';
	}
	/** @returns {void} Garde un accès à la conversation dans la barre latérale sur ordinateur. */
	function minimize() {
		minimized = !mobile;
		close();
	}
	/** @param {Thread} thread Fil à retirer. @returns {void} */
	function remove(thread: Thread) {
		running.get(thread.id)?.abort();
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
	/** @returns {Promise<void>} Exécute la demande dans son fil d'origine. */
	async function send() {
		const t = current;
		const messageScope = scope;
		const question = t?.draft.trim();
		if (!t || !question || t.busy || !consent) return;
		const owner = project;
		const check = owner ? projectTask(owner) : () => false;
		const revision = owner ? getProjectSession(owner).history.revision : 0;
		const controller = new AbortController();
		const id = crypto.randomUUID();
		running.set(t.id, controller);
		const receipt: CommunityReceipt = {};
		const draft = t.draft;
		t.pendingQuestion = question;
		t.draft = '';
		t.busy = Date.now();
		void tick().then(() => {
			if (scroll && current === t) scroll.scrollTop = scroll.scrollHeight;
		});
		t.error = '';
		t.denial = undefined;
		tip = '';
		try {
			const snapshot = owner ? encodeProject(owner) : undefined;
			const routes = [...destinations(owner).keys(), ...guideRoutes];
			const editor = owner?.projectEditorState;
			const resources = owner
				? translationResources(owner, globalState.settings?.savedVideoStylePresets ?? [])
				: undefined;
			const mapping = {
				preset: resources?.presets.map((p) => p.id),
				source: resources?.presets.flatMap((p) => p.translations.map((t) => t.name))
			};
			const members = owner ? recipients(owner) : [];
			const context = {
				handbook,
				batch:
					members.length > 1
						? {
								scope: globalState.shared.batchReview.writeScope,
								count: members.length,
								contract:
									'Optional proposal.batch equals the exact active scope only for explicit cross-project requests. Only static source or translation styles (number, select, color, boolean). Omit for a single project.'
							}
						: undefined,
				contract,
				clipScope: true,
				translationResources: resources,
				structureEdits: true,
				transitionEdits: true,
				sceneEdits: true,
				documentEdits: !!owner,
				speechTranslationEdits: owner?.kind === 'speech',
				largeEdits: !!owner,
				removeEdition: !!resources && members.length <= 1,
				linkedRegroup: !!owner,
				sceneNames: owner ? sceneNames : undefined,
				animationNames: owner
					? animationVariantCounts.map((count, i) =>
							Array.from({ length: count }, (_, v) => animationName(i, v))
						)
					: undefined,
				timelineEdits: true,
				duration: owner?.content.timeline.getLongestTrackDuration().ms,
				layerOrder: owner ? getOverlayLayerOrder(owner.content) : undefined,
				commands: [
					...(resources
						? [
								{
									singleChange: true,
									target: 'translations',
									key: 'add',
									value: { edition: resources.installed.map((e) => e.name), ...mapping },
									description:
										'Add one new project edition, optionally styled from a local preset translation in the same operation.'
								},
								{
									singleChange: true,
									target: 'translations',
									key: 'preset',
									value: {
										edition: owner?.content.projectTranslation.addedTranslationEditions.map(
											(e) => e.name
										),
										...mapping
									},
									description:
										'Copy local preset translation style to an existing project edition across languages.'
								},
								'Translation value properties are enums, select one scalar per property. Static appearance only, preserving fonts, reading, direction and animation.'
							]
						: []),
					'Single media cut: target clip:<outgoing id>, key transition, value {next:incoming numeric id,effect,alignment:start|center|end,duration:integer ms} or {next,remove:true}. Use adjacent media of the same track and matching effect kind.',
					'Standalone clip:<id> operations: split at absolute ms (aligned words or independent media), splitKeep at absolute ms (repeat subtitle text), duplicate at free absolute ms (independent media), mergeVisual or unmergeVisual with {next:adjacent subtitle numeric id,track:text track name}.',
					'export/settings object: selectedChoice video|subtitles|images|thumbnail|chapters, videoStartTime + videoEndTime ms, skipRanges [{startTime,endTime}], exportOnlyRecitation boolean, fps 1..120, videoCodec h264|h265, bitrate 0 or 0.1..200, audioKbps 96|128|192|256|320, keyframes 0..60, subtitleFormat SRT|VTT. Native confirmation only. Speech excludes thumbnail, chapters and recitation. Android excludes images.',
					'Style scope clip:<id> for one matched subtitle',
					'Track order bottom to top: track target, key above or below, value other text track ID',
					'Single timeline edit only: clip:<id> key move, trimStart or trimEnd, absolute timeline ms. No overlaps or extensions.'
				],
				language: $locale,
				settingsMenu: settingsMenu(),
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
				},
				false,
				receipt
			)) as Reply;
			if (reply.proposal) reply.proposal.members = reply.proposal.batch ? members : undefined;
			if (reply.proposal)
				reply.proposal.selection = reply.proposal.changes.some((c) => c.scope === 'selection')
					? context.selection
					: undefined;
			validateReply(reply, snapshot);
			receipt.finish?.(true);
			delete reply.candidate;
			const state = reply.proposal ? 'available' : undefined;
			const diffs =
				reply.proposal &&
				owner &&
				owner === project &&
				(check() || reply.proposal.changes.some((c) => c.key === 'patch' || c.key === 'regroup'))
					? (await planFor(owner, reply.proposal)).diffs
					: undefined;
			const follow =
				t === current &&
				(!scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 100);
			t.pendingQuestion = undefined;
			t.messages.push({ id, scope: messageScope, question, images: t.images, reply, state, diffs });
			t.images = [];
			await tick();
			if (follow && scroll && current === t) scroll.scrollTop = scroll.scrollHeight;
		} catch (error) {
			receipt.finish?.(false);
			t.draft = draft;
			if (controller.signal.aborted) return;
			if (error instanceof CommunityDenied) t.denial = error;
			else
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
		const go = destinations(project, target).get(target);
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
	/** @param {string} key Propriété. @param {string} target Calque. @returns {string|undefined} Libellé de l’éditeur ou comparaison JSON. */
	function changeLabel(key: string, target: string): string | undefined {
		switch (key) {
			case 'wordLinks':
				return $animationLabels.cameraGroup();
			case 'regroup':
				return target === 'arabic' ? $LL.editor.subtitles() : $LL.editor.toReview();
			case 'excerpt':
				return $LL.editor.translationDesk.selected();
			case 'batch':
				return $LL.batch.scopeLabel();
			case 'split':
				return $LL.editor.splitAtCursor();
			case 'splitKeep':
				return $touchTimeline.splitKeepText();
			case 'mergeVisual':
				return target === 'arabic' ? $LL.editor.mergeArabic() : $LL.editor.mergeTranslation();
			case 'unmergeVisual':
				return $LL.editor.splitVisualMergeHere();
			case 'duplicate':
				return $LL.style.screens.duplicate();
			case 'remove':
				return $LL.batch.removeEdition();
			case 'add':
				return $LL.translations.addTranslation();
			case 'preset':
			case 'preset3d':
				return $LL.editor.presetsLabel();
			case 'fade':
				return $LL.style.screens.fadeIn();
			case 'name':
				return '';
			case 'hidden':
				return $touchTimeline.hide();
			case 'environment':
				return $animationLabels.environment();
			case 'animation-13':
				return $animationLabels.cameraTab();
		}
		if (key.startsWith('screen:')) return '';
		if (key.startsWith('camera:')) return sceneNames[key.split(':')[1]];
		const title = getStyleName(key, $LL);
		return title === key ? undefined : title;
	}
	/** @param {unknown} value Valeur contrôlée. @returns {string} Différence lisible sans balisage actif. */
	function describe(value: unknown, key = ''): string {
		if (
			typeof value === 'string' &&
			(key === 'preset3d' ||
				key === 'environment' ||
				key.startsWith('camera:') ||
				key === 'kind') &&
			Object.hasOwn(sceneNames, value)
		)
			return sceneNames[value];
		if (
			key === 'animation-13' &&
			value &&
			typeof value === 'object' &&
			'variant' in value &&
			typeof value.variant === 'number'
		) {
			const controls = 'camera' in value ? describe(value.camera) : '';
			return [animationName(13, value.variant), controls].filter(Boolean).join(' · ');
		}
		return value == null
			? '—'
			: typeof value === 'boolean'
				? value
					? '✓'
					: '✕'
				: Array.isArray(value)
					? value.map((item) => describe(item)).join(' · ')
					: typeof value === 'object'
						? Object.entries(value)
								.map(([k, v]) => {
									if (k === 'controls') return describe(v);
									const label =
										k === 'behind'
											? $LL.settings.shortcutAction.LAYER_BACK
											: k === 'tint'
												? $LL.style.screens.color
												: $LL.style.screens[k as keyof typeof $LL.style.screens];
									return ((typeof label === 'function' && label()) || k) + ' ' + describe(v, k);
								})
								.join(' · ')
						: String(value);
	}
	/** @param {Entry} entry Proposition du message. @param {'compare'|'apply'} action Intention explicite.
	 * @returns {Promise<void>} Validation à chaque clic, aperçu sur copie isolée. */
	async function act(entry: Entry, action: 'compare' | 'apply') {
		const owner = project;
		const proposal = entry.reply.proposal;
		if ((entry.scope ?? current?.scope) !== scope) return;
		if (!owner || !proposal || entry.state !== 'available' || !current?.messages.includes(entry))
			return;
		if (loading) return;
		if (action === 'compare' && preview?.id === entry.id) {
			preview = undefined;
			return;
		}
		loading = entry.id;
		tip = '';
		try {
			// Charger la lecture avant l’aperçu ou l’application, jamais à la réception du message.
			for (const { key, value } of proposal.changes) {
				if (key !== 'riwayah' || !isNonHafsRiwayah(value)) continue;
				try {
					await RiwayahProvider.prefetch(value);
				} catch {
					tip = $LL.settings.resources.failure();
					return;
				}
			}
			if (owner !== project) return;
			const plan = await planFor(owner, proposal);
			if (owner !== project || !current?.messages.includes(entry) || entry.state !== 'available')
				return;
			if (
				(!entry.diffs &&
					proposal.changes.some(
						(c) => c.key === 'patch' || c.key === 'regroup' || c.key === 'remove'
					)) ||
				(entry.diffs && JSON.stringify(entry.diffs) !== JSON.stringify(plan.diffs))
			) {
				entry.diffs = plan.diffs;
				preview = undefined;
				tip = copy.proposalUnavailable();
				return;
			}
			entry.diffs = plan.diffs;
			if (action === 'apply') {
				if (plan.diffs.length) await plan.apply();
				entry.state = 'applied';
				AnalyticsService.increment('dotty_accepted');
				if (proposal.batch && collective.report.some((line) => !line.startsWith('✓'))) {
					entry.appliedCount = 1 + collective.report.filter((line) => line.startsWith('✓')).length;
					entry.state = 'partial';
				}
				if (proposal.changes.some((c) => c.target === 'export') && owner === project) {
					owner.projectEditorState.currentTab = ProjectEditorTabs.Export;
					if (mobile) close();
				}
				preview = undefined;
			} else {
				const valid = projectTask(owner);
				const documentCopy = 'previewCopy' in plan;
				const scene = documentCopy ? plan.previewCopy() : owner.clone();
				if (!documentCopy) {
					getProjectSession(scene);
					if (plan.diffs.length)
						await (
							await prepareEditor(
								scene,
								proposal,
								globalState.settings?.savedVideoStylePresets ?? [],
								scene.projectEditorState.export
							)
						).apply();
				}
				const track = scene.content.timeline.getSubtitleTrack();
				const moment =
					presetCoverTimes(scene)[0] ?? owner.projectEditorState.timeline.cursorPosition;
				const local = plan.diffs.find((d) => d.clip != null)?.clip;
				const clip = track.clips.find((c) =>
					local != null ? c.id === local : c.startTime <= moment && c.endTime > moment
				);
				const animation = proposal.changes.find(
					(c) => c.key === 'fade' || c.key.startsWith('animation-')
				);
				const times = [clip ? (clip.startTime + clip.endTime) / 2 : moment];
				const cut = proposal.changes.find((c) => c.key === 'transition');
				if (cut) {
					const id = Number(cut.target.slice(5));
					for (const document of [scene, owner]) {
						const lane = document.content.timeline.tracks.find((t) =>
							t.clips.some((c) => c.id === id)
						);
						const effect = lane?.transitions.find((t) => t.outgoingId === id);
						const outgoing = lane?.clips.find((c) => c.id === id);
						if (!effect || !outgoing) continue;
						const { start } = transitionRange(outgoing.endTime, effect.duration, effect.alignment);
						times.splice(
							0,
							1,
							...Array.from({ length: 6 }, (_, i) => start + (effect.duration * i) / 6)
						);
						break;
					}
				} else if (clip && animation) {
					const span = Math.min(clip.endTime - clip.startTime, 1500);
					const start = animation.key === 'animation-1' ? clip.endTime - span : clip.startTime;
					times.splice(0, 1, ...Array.from({ length: 6 }, (_, i) => start + (span * i) / 6));
				}
				const signal = AbortSignal.timeout(20000);
				const images = [];
				for (const time of times) {
					if (!valid() || project !== owner || !open || !current?.messages.includes(entry)) return;
					images.push(await coverImage(scene, time, signal));
				}
				if (valid() && project === owner && open && current?.messages.includes(entry))
					preview = { id: entry.id, urls: images.map((image) => URL.createObjectURL(image)) };
			}
		} catch (error) {
			AnalyticsService.diagnose('dotty', action === 'apply' ? 'apply' : 'render', error, {
				mode: 'community'
			});
			tip = copy.proposalUnavailable();
		} finally {
			loading = '';
		}
	}
</script>

{#snippet bubble(question: string, images?: string[])}
	<div class="mine" dir="auto">
		{#each images ?? [] as src, i (i)}
			<img {src} alt="" />
		{/each}{question}
	</div>
{/snippet}

<CommunityNotice />

{#if minimized && !open && !mobile}
	<div class="ai-dock minimized">
		<CollapsedPanel
			right
			icon="forum"
			label="Dotty"
			title={'Dotty · ' + copy.community()}
			onclick={() => (open = true)}
			onclose={() => (minimized = false)}
		/>
	</div>
{:else if open && current}
	<div class:modal-wrapper={mobile} class:ai-dock={!mobile} style={dock.style}>
		{#if !mobile && dock.beside}
			<Divider
				orientation="vertical"
				reverse
				min={150}
				max={dock.maxWidth}
				persist={false}
				bind:value={() => dock.width, (v) => (dock.width = v)}
				onResizeEnd={(cancelled) => {
					if (!cancelled && dock.reducing) minimize();
					dock.finishResize(cancelled);
				}}
			/>
			{#if dock.reducing}<MinimizeOverlay />{/if}
		{/if}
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
				<strong>Dotty · {copy.community()}</strong>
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
				<button aria-label={mobile ? $LL.common.close() : $LL.home.collapse()} onclick={minimize}
					><span class="material-icons">close</span></button
				>
			</div>
			{#if !mobile && dock.folded && !dock.full}{:else if history}
				<div class="feed">
					{#each list as t (t.id)}
						<div class="flex items-center gap-2">
							<button
								class="flex min-w-0 grow items-baseline gap-2 py-2 text-start"
								onclick={() => {
									selected = { id: t.id, scope };
									history = false;
								}}
							>
								<span class="truncate" dir="auto"
									>{t.messages[0]?.question || t.pendingQuestion || t.draft || copy.newChat()}</span
								>
								<small class="max-w-[48%] shrink-0 truncate text-secondary" title={origin(t)}
									>(<bdi>{origin(t)}</bdi>)</small
								>
							</button><button aria-label={copy.remove()} onclick={() => remove(t)}
								><span class="material-icons">delete_outline</span></button
							>
						</div>
					{:else}<p>{copy.empty()}</p>{/each}
				</div>
			{:else}
				{#if current.scope !== scope}
					<div
						role="status"
						class="border-b border-color px-3 py-2 text-sm text-secondary break-words"
					>
						{current.scope === 'home'
							? copy.fromHome()
							: copy.otherProject({ name: origin(current) })}
					</div>
				{/if}
				<div class="feed" bind:this={scroll} aria-live="polite">
					{#if !current.messages.length && !current.busy}
						<div class="welcome">
							<span class="material-icons-outlined text-accent">forum</span>
							<h2>Dotty</h2>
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
						{@const guide = replyGuide(reply.links)}
						{@const editSummary = reply.proposal?.changes.some(
							(c) => c.key === 'patch' || c.key === 'regroup'
						)
							? reply.proposal.summary
							: undefined}
						{@render bubble(entry.question, entry.images)}
						<p dir="auto">
							{#each (editSummary ?? reply.message).split('**') as part, i (i)}{#if i % 2}<b
										>{part}</b
									>{:else}{part}{/if}{/each}{#each reply.links.filter((link) => link.target !== 'help' && !link.target.startsWith('guide:')) as link, i (i)}<button
									class="link"
									onclick={() => navigate(link.target)}>{link.label} ↗</button
								>{/each}{#if guide}<button class="link" onclick={() => openUrl(guide.url)}
									>{$LL.home.documentation()} ↗</button
								>{/if}
						</p>
						{#if guide?.media}
							<!-- svelte-ignore a11y_media_has_caption (Les sous-titres sont disponibles sur la page du guide.) -->
							<video
								class="mt-2 aspect-video w-full max-w-lg rounded-lg bg-black"
								controls
								playsinline
								preload="none"
								aria-label={$LL.home.documentation()}
								poster={guide.media + '.jpg'}
								src={guide.media + '.mp4'}
							></video>
						{/if}
						{#if reply.proposal && (entry.scope ?? current.scope) !== scope}
							<div class="proposal">
								{#if !editSummary}<p>{reply.proposal.summary}</p>{/if}
								<small>{origin(current, entry.scope)}</small>
							</div>
						{:else if reply.proposal}
							{@const changes = entry.diffs?.length ? entry.diffs : reply.proposal.changes}
							<div class="proposal">
								{#if editSummary}
									{#if reply.message.trim() !== editSummary.trim()}
										<details class="change">
											<summary class="cursor-pointer">{$LL.common.details()}</summary>
											<p dir="auto">{reply.message}</p>
										</details>
									{/if}
								{:else if !reply.message
									.trim()
									.toLowerCase()
									.includes(reply.proposal.summary.trim().toLowerCase())}<p>
										{reply.proposal.summary}
									</p>{/if}
								<small
									>{project?.detail.name}
									{#if reply.proposal.batch}
										· {$LL.batch[reply.proposal.batch]()} ({reply.proposal.members?.length}){/if}
									{#if reply.proposal.selection}
										· {reply.proposal.selection.length} {$LL.editor.subtitles()}{/if}</small
								>

								{#each changes.slice(0, expanded === entry.id ? changes.length : 40) as c (c)}
									{@const screen = c.key.startsWith('screen:')
										? (project?.content.screenEffects[c.key]?.kind ??
											(c.key.slice(7) as ScreenKind))
										: undefined}
									{@const label =
										screen && screenKinds.includes(screen)
											? $LL.style.screens[screen]()
											: c.target === 'export'
												? $LL.editor.export()
												: c.target === 'arabic'
													? project?.kind === 'speech'
														? $LL.editor.normalText()
														: $LL.editor.arabic()
													: c.target === 'global'
														? $touchTimeline.global()
														: c.target === 'project'
															? project?.detail.name
															: (project?.content.projectTranslation.addedTranslationEditions.find(
																	(e) => e.name === c.target
																)?.author ?? c.target)}
									{@const position =
										'clip' in c && c.clip != null
											? (project?.content.timeline
													.getSubtitleTrack()
													.clips.findIndex((clip) => clip.id === c.clip) ?? -1) + 1
											: 0}
									{@const title = changeLabel(c.key, c.target)}
									{#if ('json' in c && c.json) || ('before' in c && title === undefined)}
										<details class="json-diff change">
											<summary
												><small>JSON</small>{#if label && c.target !== 'project'}<bdi>{label}</bdi
													>{#if position}&nbsp;#{position}{/if} ·
												{/if}
												<bdi
													>{c.key === 'content/timeline/markers'
														? $touchTimeline.marker()
														: c.key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('/', ' › ')}</bdi
												>
											</summary>
											{#each ['before', 'after'] as side (side)}
												<strong
													>{$LL.editor.referenceDetection[side as 'before' | 'after']()}</strong
												>
												<pre dir="ltr">{JSON.stringify(
														side === 'before' ? c.before : c.after,
														null,
														2
													) ?? '—'}</pre>
											{/each}
										</details>
									{:else if 'before' in c && ['wordLinks', 'regroup', 'excerpt'].includes(c.key)}
										<div class="word-diff change">
											<bdi>{label}</bdi> · {title}{#if position}&nbsp;#{position}{/if}
											{#each ['before', 'after'] as side (side)}
												{@const text = side === 'before' ? c.before : c.after}
												<div>
													<small
														>{$LL.editor.referenceDetection[side as 'before' | 'after']()}</small
													><bdi>{Array.isArray(text) ? text.join(' | ') : String(text)}</bdi>
												</div>
											{/each}
										</div>
									{:else}
										<div class="change">
											<bdi>{label}</bdi>&ensp;{title ?? c.key}
											{#if position}
												· #{position}{/if}
											{#if 'before' in c}<bdi>{describe(c.before, c.key)}</bdi>{/if} →
											<bdi>{'after' in c ? describe(c.after, c.key) : describe(c.value, c.key)}</bdi
											>
										</div>
									{/if}
								{/each}
								{#if changes.length > 40}
									<button
										class="link"
										aria-expanded={expanded === entry.id}
										onclick={() => (expanded = expanded === entry.id ? '' : entry.id)}
										>{expanded === entry.id ? '−' : '+'}{changes.length - 40}</button
									>
								{/if}
								{#if preview?.id === entry.id}<img
										class="w-full rounded-lg"
										src={preview.urls[frame] ?? preview.urls[0]}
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
												AnalyticsService.increment('dotty_declined');
												preview = undefined;
											}}
											><span class="material-icons" aria-hidden="true">close</span
											>{copy.decline()}</button
										>
										{#if reply.proposal.changes.some((c) => c.target !== 'project')}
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
								{:else}
									{@const applied = entry.state === 'applied'}
									<span class="status" class:text-green-400={applied} class:danger-color={!applied}>
										<span class="material-icons" aria-hidden="true"
											>{applied
												? 'task_alt'
												: entry.state === 'partial'
													? 'warning'
													: 'block'}</span
										>
										{entry.state === 'partial'
											? copy.applied() +
												' · ' +
												entry.appliedCount +
												' / ' +
												reply.proposal.members?.length
											: applied
												? copy.applied()
												: copy.declined()}
									</span>
								{/if}
							</div>
						{/if}
					{/each}
					{#if current.pendingQuestion}
						{@render bubble(current.pendingQuestion, current.images)}
					{/if}
					{#if current.busy}
						<AiWaiting startedAt={current.busy} activity={current.activity} />
					{/if}
					{#if tip}<p role="alert" class="text-red-400">{tip}</p>{/if}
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
					<div class="max-h-[25dvh] overflow-auto">
						<CommunityFeedback task="chat" denial={current.denial} />
						{#if current.error}<p role="alert" class="mb-2 text-red-400">{current.error}</p>{/if}
					</div>
					<div class="flex items-center justify-between gap-1">
						<div class="context" title={copy.privacy()}>
							{project ? copy.context() + ' — ' + project.detail.name : copy.noProject()}
						</div>
						{#if consent}<CommunityBalance action="chat" />{/if}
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
	.ai-dock.minimized {
		inset-block: var(--titlebar-height) 0;
		inset-inline-end: 0;
	}
	.ai-dock.minimized ~ :global(main) {
		margin-inline-end: 32px;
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
		min-height: 44px;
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
	.word-diff {
		margin: 6px 0;
	}
	.word-diff > div {
		display: flex;
		align-items: baseline;
		gap: 8px;
		padding: 3px 0;
	}
	.word-diff small {
		font-size: 11px;
		flex: none;
	}
	.word-diff > div bdi {
		flex: 1;
		font-size: 14px;
	}
	.word-diff > div:last-child {
		color: var(--accent-primary);
	}
	.json-diff {
		margin-block: 6px;
		border: 1px solid var(--border-color);
		border-radius: 8px;
		padding: 6px 9px;
		overflow-wrap: anywhere;
	}
	.json-diff summary {
		cursor: pointer;
		padding-block: 3px;
	}
	.json-diff small {
		float: inline-end;
		color: var(--accent-primary);
		margin-inline-start: 4px;
	}
	.json-diff strong {
		display: block;
		margin-block: 6px 3px;
	}
	.json-diff pre {
		max-height: 9rem;
		overflow: auto;
		white-space: pre-wrap;
		text-align: left;
		font-size: 11px;
		background: var(--bg-accent);
		border-radius: 6px;
		padding: 6px;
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
	.mine,
	.feed p,
	.feed p b {
		user-select: text;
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
		display: inline;
		padding: 0;
		min-height: 0;
		margin-inline-start: 0.35em;
		font: inherit;
	}
	.status {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		margin-top: 8px;
		font-weight: 500;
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
		.welcome span {
			display: none;
		}
	}
</style>
