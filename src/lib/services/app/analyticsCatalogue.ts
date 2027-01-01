import type { UnknownRecord } from '$lib/types/common';

export const schema = 4;
const project = 'project_type is_batch_project';
const result = 'workflow_id duration_ms outcome';
export const graphicsFields =
	'renderer_mode gpu_type gpu_operation gpu_reason dxgi_removed_reason windows_build display_vendor display_device display_driver remote_session warp_loaded';
const ai =
	project + ' ' + result + ' mode item_count completed_count failed_count needs_review_count';
const update = 'method target_version error_category';
const mediaTools = 'setup_surface archive tool_release revision windows_build';
const mediaFailure =
	' operation diagnostic_step diagnostic_code error_code install_step os_code http_status diagnostic_kind';
const transfer = ' received_bytes total_bytes';
const video =
	project +
	' ' +
	result +
	' is_batch_export video_duration_seconds video_width video_height fps queued queue_ms pause_ms render_ms codec encoder resolution ratio translated languages preset animated animation_types effects effect_types green transparent promotion export_only_recitation selection skipped_ranges skipped_range_count failure_stage cancel_source';
export const sections = [
	'video',
	'subtitles',
	'translations',
	'style',
	'animations',
	'export'
] as const;
export const catalogue = {
	app_opened: 'origin',
	app_installed: '',
	launch_classified: 'origin',
	app_updated: 'from_version to_version',
	app_update_detected: update,
	app_update_started: update,
	app_update_failed: update,
	resources_finished:
		result +
		' failure_stage reason resource_pack resource_step provider attempt diagnostic_code http_status os_code' +
		transfer,
	media_tools_install_started: mediaTools,
	media_tools_installed: mediaTools + ' duration_ms',
	media_tools_install_failed: mediaTools + mediaFailure + ' install_phase duration_ms' + transfer,
	media_tools_detection_failed: mediaTools + mediaFailure,
	media_tools_detected: mediaTools,
	media_tools_skipped: 'setup_surface',
	migration_completed:
		result +
		' origin detected selected clean warnings skipped failed missing_media local_translations incidents',
	project_created: project,
	project_imported: project,
	project_duplicated: project,
	project_opened: project,
	project_editing_session_completed:
		project +
		' ' +
		result +
		' asset_count media_video media_audio media_image translations_added languages editions presets_applied presets_saved presets_library presets_local dotty_accepted dotty_declined ' +
		sections.map((k) => k + '_ms').join(' '),
	video_export_started: video,
	video_exported: video,
	video_export_failed: video + ' diagnostic_code os_code',
	video_export_canceled: video,
	ai_translation_finished: ai,
	ai_bold_finished: ai,
	ai_wbw_translation_finished: ai,
	ai_segmentation_finished:
		ai + ' operation provider diagnostic_step diagnostic_code http_status os_code',
	batch_created: 'item_count project_type',
	batch_stage_completed:
		result + ' stage mode item_count completed_count failed_count skipped_count needs_review_count',
	subtitles_exported: project + ' format included_target_count subtitles_count outcome',
	ytb_chapters_exported: project + ' chapters_count outcome',
	images_exported: project + ' outcome item_count',
	project_data_exported: project + ' outcome',
	youtube_upload_finished: project + ' ' + result,
	quran_auth_finished: result,
	quran_bookmark_changed: 'outcome change_count failed_count',
	reflection_finished: 'outcome',
	error: 'error_count',
	error_diagnostic:
		project +
		' editor_tab exception_type technical_summary call_sites burst_count reason progress_permille codec encoder ' +
		result +
		' operation resource_pack resource_step diagnostic_step diagnostic_code http_status os_code mode provider attempt source_module source_line source_column timeline_ms gpu_backend gpu_vendor gpu_device array_length array_index ' +
		graphicsFields
} as const;
export type EventName = keyof typeof catalogue;
const choices: Record<string, string> = {
	editor_tab: sections.join(' '),
	operation:
		'javascript startup task segmentation word_timing hifz madd dotty community translation_trim translation_bold translation_wbw translation_review subtitle_split detect_subtitle_corrections detect_subtitle_references add_speech_tashkeel rearrange_subtitle_words suggest_meaning_export_ranges project_translation meaning_export transcribe_audio_chunk project autosave backup migration settings media_import media_download media_effect media_tools yt-dlp deno stock_media recitation resource font preset preview video_export image_export export_queue export_history subtitles_export chapters_export data_export youtube youtube_metadata hugging_face quran_auth bookmark reflection update batch batch_media batch_segmentation batch_translation batch_export batch_style feedback',
	diagnostic_step:
		'exception rejection initialize read write open save index import request wait response validate apply finish prepare download install repair update detect decode render encode publish refresh upload connect disconnect authorization manifest store restart',
	diagnostic_code:
		'rust_panic index_out_of_bounds unknown type_error syntax_error reference_error range_error unsafe_mutation network timeout rate_limit unauthorized forbidden http service_unavailable storage_full permission missing busy conflict invalid_input invalid_response model_refused trim_request_id trim_disconnected trim_extra_words trim_gap trim_duplicate_range trim_overlap trim_not_object trim_missing_verses trim_invalid_verse trim_invalid_key trim_duplicate_verse trim_no_segments trim_unexpected_verse trim_missing_verse trim_invalid_segments trim_segment_count trim_unexpected_index trim_duplicate_index trim_empty_text trim_missing_segments empty_response segment_error invalid_segment_timing invalid_segment_reference invalid_word_reference invalid_word_timing no_usable_clips invalid_timing invalid_audio audio_size no_speech source_changed expired process_exit engine_unavailable engine_timeout gpu resource_limit video_memory_limit stream_limit broken_pipe codec encoder_stall encoder_fallback export_retry decode integrity write_failed window_closed',
	gpu_backend: 'Dx12 Vulkan Metal Gl BrowserWebGpu Noop',
	renderer_mode: 'Auto Gpu Integrated Cpu',
	gpu_type: 'Other IntegratedGpu DiscreteGpu VirtualGpu Cpu',
	gpu_operation: 'present acquire configure pipeline texture_view submit initialize unknown',
	gpu_reason:
		'device_lost submission_timeout out_of_memory not_configured already_acquired texture_destroyed surface validation unknown',
	provider: 'groq elevenlabs hugging_face qrtt qc enc packs',
	resource_pack: 'qpc1 qpc2 qpc4 wbw riwayat calligraphy translation',
	resource_step:
		'catalog download archive cdn backup calligraphy write read install inventory remove preview decode',
	setup_surface: 'startup settings',
	archive: '7z zip exe bundled',
	install_phase: 'downloading verifying extracting testing',
	install_step:
		'create_folder lock_folder create_staging_folder write_download connect timeout download archive_size archive_hash extract remove_archive verify_executable ffmpeg ffprobe yt-dlp deno test_mp4 write_receipt publish_folder postcheck unknown',
	error_code:
		'unavailable busy catalogue_changed network verification installation missing incompatible binary_not_found binary_not_executable binary_exec_failed invalid_version invoke_failed',
	diagnostic_kind:
		'timeout process_exit missing missing_feature incompatible invalid_sample executable_size executable_hash',
	project_type: 'speech recitation',
	outcome: 'completed partial failed canceled skipped available interrupted',
	origin: 'new v3 minbar returning first unknown mixed',
	method: 'play desktop',
	mode: 'local cloud community manual personal imported',
	failure_stage:
		'pending recording adding_audio processing_background adding_subtitles exported error canceled creating_video merging_files capturing_frames initializing startup download catalog install prepare render encode publish',
	cancel_source: 'export_monitor app_close interrupted',
	reason:
		'network integrity size storage canceled unknown timeout broken_pipe codec gpu process_exit encoder_reopen resource_limit',
	error_category: 'authorization manifest download install store restart',
	stage:
		'media_import segmentation translation_add translation_fetch ai_trim ai_split style_apply video_export youtube_chapters_export subtitle_json_export',
	codec: 'H.264 H.265 VP9 ProRes',
	encoder: 'hardware software',
	ratio: 'portrait landscape square',
	selection: 'full range custom',
	format: 'srt vtt txt json ass'
};
const flags =
	'is_batch_export is_batch_project queued translated preset animated effects green transparent promotion export_only_recitation skipped_ranges remote_session warp_loaded'.split(
		' '
	);
const ranges: Record<string, RegExp> = {
	exception_type:
		/^(?:[A-Z][a-zA-Z]{0,40}Error|Error|DOMException|String|Object|Number|Boolean|Unknown)$/,
	call_sites:
		/^(?:(?:[a-zA-Z0-9_.-]{1,64}\.js:)?[1-9]\d{0,8}:[1-9]\d{0,8})(?: > (?:[a-zA-Z0-9_.-]{1,64}\.js:)?[1-9]\d{0,8}:[1-9]\d{0,8}){0,5}$/,
	source_module:
		/^(?:(?:text|gpu|media|encoding|export|wgpu)\/)?[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,95}\.rs$/,
	display_driver: /^\d{1,6}(?:\.\d{1,6}){1,3}$/,
	dxgi_removed_reason: /^0x[0-9A-F]{8}$/,
	tool_release: /^\d{1,6}\.\d{1,6}(?:\.\d{1,6})?$/,
	workflow_id: /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,
	resolution: /^\d{1,5}x\d{1,5}$/,
	languages: /^(?:[a-z]{2,3}|other|unknown)(?:,(?:[a-z]{2,3}|other|unknown)){0,19}$/,
	editions:
		/^(?:custom|(?:qc|enc)-[a-z0-9_-]{1,60})(?:,(?:custom|(?:qc|enc)-[a-z0-9_-]{1,60})){0,19}$/,
	effect_types: /^\d{1,4}(,\d{1,4}){0,31}$/,
	animation_types: /^\d{1,4}(,\d{1,4}){0,31}$/
};
export const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

// Keep technical vocabulary only. Arbitrary strings may be subtitles, secrets or server responses.
const vocabulary = new Set(
	` Array CanvasRenderingContext2D DOMException Document Element Error EventTarget HTMLElement
   IntersectionObserver JSON MutationObserver Node Object Promise RangeError ReferenceError
   ResizeObserver SyntaxError TypeError URL WebAssembly WebGL Window Worker a abort aborted
   access active add after allowed already an and animation api append application applied are
   argument arguments array as assign async at attribute audio available background be before
   between block blocked body bound boundary bounds broken buffer build but by byte bytes cache
   calculation call callback called can canceled cancelled cannot change changed child chunk
   class client clone closed code column completed component connection constructor content
   context convert core could crash create cycle data decode default defined deleted denied
   depth destroy detached detected device did disconnect disconnected dispatch disposed do
   document does duplicate during dynamic dynamically effect effective element empty encode end
   engine error event events exceeded exception execute executing execution expected export
   extension failed failure fetch file filter find first fit focus for format found frame from
   frozen function get global handle handler has have height host http id image import imported
   importing in index initialization initialize initialized input insert install instance
   internal into invalid is it item iterable iterator javascript join json key layout length
   limit line list load loaded loading local locked loop lost map match maximum may media memory
   message method missing module mount mounted must mutation name native network new no node not
   notifications null object observer of offset on open operation or out output over overflow
   parameter parent parse parsed pending permission pipeline pop position processing promise
   properties property push query range read reading readonly received recursion redirect reduce
   reference refresh rejected rejection remove render replace request required resize resolved
   resolving resource response result returned row running scheduled script scroll security send
   server set setting size slice source split stack stale start state status storage stream
   string supported surface synchronously syntax target text that the this time timed timeout to
   token too transition translation triggered trim type unavailable uncaught undefined
   undelivered under unexpected unhandled unknown unsafe unsupported update valid value video
   view violation was watching were when while window with without write writing`
		.trim()
		.split(/\s+/)
);
/** @param {string} text Untrusted error text. @returns {string} Bounded technical words from the first line only. */
export function technicalSummary(text: string): string {
	const summary = text
		.slice(0, 512)
		.split(/[\r\n]/, 1)[0]
		.replace(
			/\b(?:authorization|bearer|password|token|secret|cookie|api[-_]?key)\b.*$|['"\x60].*?['"\x60]|\S*[@/\\].*$|[{<].*$/gi,
			' ... '
		)
		.trim()
		.split(/\s+/)
		.slice(0, 32)
		.map((word) => word.replace(/^[(:]+|[),:.!]+$/g, ''))
		.map((word) => (vocabulary.has(word) || vocabulary.has(word.toLowerCase()) ? word : '...'))
		.join(' ')
		.replace(/\.\.\.(?: \.\.\.)+/g, '...')
		.replace(/^\.\.\.$/, '');
	return summary.length <= 200 ? summary : summary.slice(0, summary.lastIndexOf(' ', 200));
}
/** @param {EventName} event Stable contract key. @param {UnknownRecord} input Untrusted counters.
 * @returns {UnknownRecord} Only bounded properties for this event, including on replay. */
export function allowed(event: EventName, input: UnknownRecord): UnknownRecord {
	const out: UnknownRecord = {};
	for (const k of catalogue[event].split(' ')) {
		let v = input[k];
		// Preserve new Rust filenames on replay, without their filesystem paths.
		if (k === 'source_module' && typeof v === 'string' && !ranges.source_module.test(v))
			v = v.split(/[\\/]/).pop();
		if (!k || v == null) continue;
		if (k === 'technical_summary') {
			if (typeof v === 'string' && v && technicalSummary(v) === v) out[k] = v;
			continue;
		}
		if ((k === 'source_line' || k === 'source_column' || k === 'burst_count') && v === 0) continue;
		if (
			(event.startsWith('media_tools_') ||
				['error_diagnostic', 'resources_finished', 'ai_segmentation_finished'].includes(event)) &&
			typeof v === 'number'
		) {
			if (!Number.isInteger(v)) continue;
			if (k === 'http_status' && (v < 400 || v > 599)) continue;
			if (k === 'os_code' && v > 65535) continue;
			if (k === 'attempt' && (v < 1 || v > 100)) continue;
			if (k === 'progress_permille' && v > 1000) continue;
		}
		const pattern = k.endsWith('_version') ? versionPattern : ranges[k];
		if (pattern) {
			if (typeof v === 'string' && pattern.test(v)) out[k] = v;
		} else if (choices[k]) {
			if (typeof v === 'string' && choices[k].split(' ').includes(v)) out[k] = v;
		} else if (flags.includes(k)) {
			if (typeof v === 'boolean') out[k] = v;
		} else if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 2147483647) out[k] = v;
	}
	// Derive the dashboard filters from validated fields, including when replaying offline events.
	if (event === 'error_diagnostic') out.error_kind = 'diagnostic';
	else if (event === 'error') out.error_kind = 'summary';
	else if (event.endsWith('_failed') || out.outcome === 'failed') out.error_kind = 'failure';
	else if (
		Number(out.failed_count) > 0 ||
		Number(out.failed) > 0 ||
		(out.outcome === 'partial' && event !== 'batch_stage_completed')
	)
		out.error_kind = 'partial';
	if (out.error_kind) out.is_error = true;
	return out;
}
