use crate::commands;


/// Enregistre la liste unique des commandes IPC exposÃ©es au frontend.
pub fn register_invoke_handler(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.invoke_handler(tauri::generate_handler![
        #[cfg(all(feature = "native-preview", any(windows, target_os = "macos", target_os = "android")))]
        crate::native_preview::native_preview,
        #[cfg(all(feature = "native-preview", any(windows, target_os = "macos", target_os = "android")))]
        crate::native_preview::export::render_project,
        #[cfg(all(feature = "native-preview", any(windows, target_os = "macos", target_os = "android")))]
        crate::native_preview::export::cancel_export,
        #[cfg(all(feature = "native-preview", any(windows, target_os = "macos", target_os = "android")))]
        crate::native_preview::export::render_progress,

        commands::resources::resource_catalog,
        commands::resources::resource_list,
        commands::resources::resource_install,
        commands::resources::resource_read,
        commands::resources::resource_verses,
        commands::resources::resource_remove,
        commands::ai_translation::trim::run_advanced_ai_trim_batch_streaming,
        commands::ai_translation::trim::prepare_manual_ai_prompt,
        commands::ai_translation::translate::run_ai_project_translation_batch_streaming,
        commands::speech_to_text::transcribe_audio_chunk,
        commands::speech_to_text::rearrange_subtitle_words,
        commands::speech_to_text::detect_subtitle_references,
        commands::speech_to_text::detect_subtitle_corrections,
        commands::speech_to_text::suggest_meaning_export_ranges,
        commands::ai_translation::bold::run_advanced_ai_bold_batch_streaming,
        commands::ai_translation::subtitle_split::run_advanced_ai_subtitle_split_batch_streaming,
        commands::ai_translation::wbw_translation::run_advanced_ai_wbw_translation_batch_streaming,
        commands::ai_translation::review::run_ai_translation_review_batch_streaming,
        commands::auth::quran_auth_secure_set,
        commands::auth::quran_auth_secure_get,
        commands::auth::quran_auth_secure_delete,
        commands::auth::hugging_face_account_connect,
        commands::auth::hugging_face_account_status,
        commands::auth::hugging_face_account_disconnect,
        #[cfg(desktop)]
        commands::downloads::download_from_youtube,
        #[cfg(target_os = "android")]
        commands::android_export::capture_android_preview,
        #[cfg(target_os = "android")]
        commands::android_export::resolve_android_directory,
        #[cfg(target_os = "android")]
        commands::android_export::save_android_download_file,
        #[cfg(target_os = "android")]
        commands::android_export::publish_android_export,
        #[cfg(target_os = "android")]
        commands::android_export::open_android_export,
        #[cfg(target_os = "android")]
        commands::android_export::share_android_export,
        #[cfg(target_os = "android")]
        commands::android_export::import_android_media,
        #[cfg(target_os = "android")]
        commands::android_export::pick_android_background_folder,
        #[cfg(target_os = "android")]
        commands::android_export::set_android_export_keep_screen_on,
        #[cfg(target_os = "android")]
        commands::android_export::set_android_landscape_allowed,
        #[cfg(target_os = "android")]
        commands::android_export::start_android_export_foreground_service,
        #[cfg(target_os = "android")]
        commands::android_export::update_android_export_foreground_service,
        #[cfg(target_os = "android")]
        commands::android_export::mark_android_export_background_ready,
        #[cfg(target_os = "android")]
        commands::android_export::stop_android_export_foreground_service,
        #[cfg(target_os = "android")]
        commands::android_export::is_android_export_notification_cancelled,
        #[cfg(target_os = "android")]
        commands::android_stream::get_local_media_url,
        commands::media::get_duration,
        commands::files::get_new_file_path,
        commands::files::save_binary_file,
        commands::files::save_file,
        commands::project_archive::pack_project_archive,
        commands::project_archive::unpack_project_archive,
        commands::files::copy_file,
        commands::files::copy_file_with_progress,
        commands::files::download_file,
        commands::files::delete_file,
        commands::files::move_file,
        commands::files::send_http_get,
        commands::files::send_http_text,
        commands::thumbnail_templates::get_thumbnail_templates,
        commands::export_persistence::load_export_entries,
        commands::export_persistence::merge_export_entries,
        commands::export_media::begin_media_removal,
        commands::export_media::end_media_removal,
        commands::export_media::reserve_export_media,
        commands::export_media::release_export_media,
        commands::system_fonts::get_system_fonts,
        commands::system_fonts::get_system_font_sources,
        commands::media::open_directory,
        commands::export_cache::manage_export_cache,
        commands::media::open_explorer_with_file_selected,
        commands::media::get_video_dimensions,
        commands::media::timeline_streams,
        commands::timeline_thumbnails::get_video_timeline_thumbnails,
        commands::media::audio_timestamp_stretch_ms,
        commands::media::normalize_audio_timestamps,
        commands::media::cut_audio,
        commands::media::apply_audio_effect,
        commands::media::measure_audio_loudness,
        commands::media::change_media_speed,
        commands::media::preview_audio_effect,
        commands::media::cut_video,
        commands::media::concat_audio,
        commands::segmentation::segment_quran_audio,
        commands::segmentation::create_quran_alignment_batch,
        commands::segmentation::segment_quran_audio_batch,
        commands::segmentation::get_segmentation_mfa_timestamps_session,
        commands::segmentation::get_segmentation_mfa_timestamps_direct,
        commands::segmentation::segment_quran_audio_local,
        commands::segmentation::segment_quran_audio_local_multi,
        commands::segmentation::segment_quran_audio_local_word_timing,
        commands::segmentation::generate_hifz_audio,
        commands::segmentation::preload_recitations,
        commands::segmentation::preload_segments,
        commands::segmentation::preload_audio_recitations,
        commands::segmentation::preload_audio,
        commands::segmentation::check_local_segmentation_ready,
        commands::segmentation::install_local_segmentation_deps,
        #[cfg(desktop)]
        commands::discord::init_discord_rpc,
        #[cfg(desktop)]
        commands::discord::update_discord_activity,
        #[cfg(desktop)]
        commands::discord::clear_discord_activity,
        #[cfg(desktop)]
        commands::discord::close_discord_rpc,
        #[cfg(desktop)]
        commands::screenshot::capture_window_screenshot,
        #[cfg(desktop)]
        commands::screenshot::capture_screen_for_color_picker,
        commands::waveform::get_audio_waveform,
        commands::diagnostics::diagnose_media_binaries,
        #[cfg(windows)]
        crate::binaries::managed::media_dependencies_status,
        #[cfg(windows)]
        crate::binaries::managed::media_dependencies_check_updates,
        #[cfg(windows)]
        crate::binaries::managed::install_media_dependency,
        #[cfg(desktop)]
        commands::youtube::youtube_auth_status,
        #[cfg(desktop)]
        commands::youtube::youtube_connect,
        #[cfg(desktop)]
        commands::youtube::youtube_disconnect,
        #[cfg(desktop)]
        commands::youtube::youtube_upload_video,
        commands::stock_media::download_pinterest_hls,
        commands::stock_media::search_stock_media,
        #[cfg(desktop)]
        commands::updater::check_qc_update,
    ])
}
